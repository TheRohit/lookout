import { readingWidth, deviceBrowserWidth } from '@/ui/adaptive'
import { useSplit } from '@/ui/panes'
import { DeviceDetail, useDeviceEditor } from '@/ui/device-detail'
import { distribution } from '@/admin/distribution'
import { DistributionStrip } from '@/admin/distribution-strip'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, FlatList, StyleSheet, View } from 'react-native'
import type { SearchBarCommands } from 'react-native-screens'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useLibrary, useReading } from '@/connection/provider'
import type { Snapshot } from '@/model'
import { Notice, Page, Refresh } from '@/ui/connection-state'
import { AppIcon, Empty, Label, Line, s, Toolbar, usePalette } from '@/ui/core'
import { DeviceRow } from '@/ui/device-row'
import { deviceList, type Filter, type Sort } from '@/admin/filter'
import DeviceFilter from '@/admin/filter-control'
import SortControl from '@/admin/sort-control'

const sortLabels = {
  Traffic: 'Most traffic',
  Name: 'Name',
  Signal: 'Weakest signal',
  'Last seen': 'Last seen',
}

export default function Devices() {
  const { snapshot } = useReading()
  const { admin, edit, editor } = useDeviceEditor()
  return (
    <>
      {snapshot ? <DeviceList d={snapshot} admin={admin} edit={edit} /> : <Page title="Devices" />}
      {editor}
    </>
  )
}

function DeviceList({
  d,
  admin,
  edit,
}: { d: Snapshot } & Pick<ReturnType<typeof useDeviceEditor>, 'admin' | 'edit'>) {
  const { source } = useLibrary()
  const [input, setInput] = useState('')
  const { focusId } = useLocalSearchParams<{ focusId?: string }>()
  const search = useRef<SearchBarCommands>(null)
  const q = useDeferredValue(input.trim())
  const [filter, setFilter] = useState<Filter>('All')
  const [sort, setSort] = useState<Sort>('Traffic')
  const p = usePalette()
  const [selection, choose] = useState<string>()
  useEffect(() => {
    if (!focusId) return
    // The native header keeps its own search text even if the list remounts.
    search.current?.cancelSearch()
    setInput('')
    setFilter('All')
    choose(undefined)
  }, [focusId])
  const results = useMemo(
    () => deviceList([...d.devices, ...d.offline], filter, sort, q),
    [d, filter, q, sort],
  )
  const { total, shares } = useMemo(
    () =>
      distribution(
        q || filter === 'Offline'
          ? []
          : filter === 'Blocked'
            ? d.devices.filter((d) => d.blocked)
            : d.devices,
      ),
    [d.devices, filter, q],
  )
  const selected = shares.find((share) => share.id === selection)
  // A device can go idle, disappear, or become private while selected.
  useEffect(() => {
    if (selection && !selected) choose(undefined)
  }, [selection, selected])
  const devices = useMemo(() => {
    if (!selected) return results
    const members = new Set(selected.devices.map((d) => d.mac))
    return results.filter((d) => members.has(d.mac))
  }, [results, selected])
  const split = useSplit()
  // A live traffic reorder must never change the device behind an open control.
  const [picked, pick] = useState(() => devices[0]?.mac)
  const active = split && devices.some((row) => row.mac === picked) ? picked : undefined
  const count =
    q || filter !== 'All'
      ? results.length + (results.length === 1 ? ' device' : ' devices')
      : d.devices.length + ' online · ' + d.offline.length + ' offline'
  return (
    <>
      <Toolbar title="Devices" />
      <Stack.SearchBar
        ref={search}
        headerIconColor={p.ink}
        textColor={p.ink}
        hintTextColor={p.secondary}
        placeholder="Name, brand, app or address"
        placement="integratedButton"
        allowToolbarIntegration={false}
        hideWhenScrolling
        onChangeText={(e) => setInput(e.nativeEvent.text)}
        onCancelButtonPress={() => setInput('')}
      />
      <View style={{ flex: 1, flexDirection: 'row', width: '100%', maxWidth: deviceBrowserWidth, alignSelf: 'center' }}>
        <FlatList
          key={focusId}
          data={devices}
          keyExtractor={(d) => d.mac}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          style={{ backgroundColor: p.bg, flex: 1, maxWidth: split ? '48%' : undefined }}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: 140,
            maxWidth: readingWidth,
            width: '100%',
            alignSelf: 'center',
          }}
          refreshControl={source.session ? <Refresh /> : undefined}
          initialNumToRender={10}
          windowSize={5}
          ListHeaderComponent={
            <View style={{ paddingTop: 8, gap: 6, paddingBottom: 4 }}>
              <Notice />
              {total > 0 ? (
                <DistributionStrip
                  shares={shares}
                  total={total}
                  count={count}
                  selected={selected?.id}
                  choose={choose}
                />
              ) : (
                <Label muted>{count}</Label>
              )}
              <View
                style={[
                  s.row,
                  {
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    rowGap: 0,
                    marginHorizontal: Platform.OS === 'ios' ? -10 : 0,
                  },
                ]}
              >
                <DeviceFilter
                  value={filter}
                  change={(value) => {
                    choose(undefined)
                    setFilter(value)
                  }}
                />
                <SortControl labels={sortLabels} value={sort} change={setSort} />
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={{ gap: 5, paddingTop: 42, alignItems: 'center' }}>
              <AppIcon
                name={
                  q
                    ? { ios: 'magnifyingglass', android: 'search' }
                    : { ios: 'laptopcomputer.and.iphone', android: 'devices' }
                }
                color={p.secondary}
                size={36}
              />
              <Empty>
                {q
                  ? 'No matches. Try a different name or address.'
                  : filter === 'Blocked'
                    ? 'No devices are blocked.'
                    : filter === 'Offline'
                      ? 'No offline devices.'
                      : 'Devices will appear here when they join the network.'}
              </Empty>
            </View>
          }
          renderItem={({ item, index }) => {
            const first = index === 0
            const last = index === devices.length - 1
            return (
              <View
                style={[styles.edge, { backgroundColor: p.rule }, first && styles.top, last && styles.bottom]}
              >
                <View
                  style={[
                    styles.cell,
                    { backgroundColor: p.surface },
                    first && styles.topInset,
                    last && styles.bottomInset,
                  ]}
                >
                  {!first && <Line inset={66} />}
                  <DeviceRow
                    totalTraffic
                    device={item}
                    now={d.ts}
                    signal={sort === 'Signal'}
                    select={split ? pick : undefined}
                    selected={split ? item.mac === active : undefined}
                  />
                </View>
              </View>
            )
          }}
        />
        {split && (
          <View style={{ flex: 1.1, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: p.rule }}>
            {active ? (
              <DeviceDetail key={active} mac={active} admin={admin} edit={edit} />
            ) : (
              <View
                style={{ paddingHorizontal: 30, flex: 1, justifyContent: 'center', alignItems: 'center' }}
              >
                <AppIcon
                  name={{ ios: 'laptopcomputer.and.iphone', android: 'devices' }}
                  size={38}
                  color={p.secondary}
                />
                <Empty>
                  {devices.length
                    ? 'Select a device to see its traffic and controls.'
                    : 'No device selected.'}
                </Empty>
              </View>
            )}
          </View>
        )}
      </View>
    </>
  )
}

// Clip the fill independently. On iOS a square row background can cover a rounded parent's border.
const styles = StyleSheet.create({
  edge: { paddingHorizontal: 1, borderCurve: 'continuous' },
  top: { paddingTop: 1, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  bottom: { paddingBottom: 1, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
  cell: { overflow: 'hidden', borderCurve: 'continuous' },
  topInset: { borderTopLeftRadius: 11, borderTopRightRadius: 11 },
  bottomInset: { borderBottomLeftRadius: 11, borderBottomRightRadius: 11 },
})
