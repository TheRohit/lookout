package dev.rohitm.lookout.feature.devices

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.brand.LocalDeviceIcons
import dev.rohitm.lookout.ui.theme.LookoutTheme
import java.io.ByteArrayOutputStream

/** Resize a picked image to 48 x 48 PNG base64, as the dashboard and router expect. */
private fun iconBase64(context: Context, uri: Uri): Result<String> = runCatching {
    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        ?: error("Choose an image from this device.")
    if (bytes.size > 5 * 1024 * 1024) error("Choose an image up to 5 MB.")
    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: error("Could not read that image. Try another file.")
    val size = 48
    val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val scale = size.toFloat() / maxOf(bitmap.width, bitmap.height)
    val matrix = Matrix().apply {
        postScale(scale, scale)
        postTranslate((size - bitmap.width * scale) / 2f, (size - bitmap.height * scale) / 2f)
    }
    canvas.drawBitmap(bitmap, matrix, android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG))
    if (bitmap !== out) bitmap.recycle()
    val stream = ByteArrayOutputStream()
    out.compress(Bitmap.CompressFormat.PNG, 100, stream)
    out.recycle()
    Base64.encodeToString(stream.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP)
}

@Composable
internal fun DeviceEditDialog(
    device: ClientDevice,
    onDismiss: () -> Unit,
    onSave: (name: String, deviceType: String?, icon: String?) -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    val existingIcons = LocalDeviceIcons.current
    val info = remember(device) { classifyDevice(device) }
    val autoInfo = remember(device) { classifyDevice(device.copy(deviceType = null, isPrivate = false)) }

    var name by remember(device.mac) { mutableStateOf(device.name.orEmpty()) }
    var typeKey by remember(device.mac) { mutableStateOf(device.deviceType?.takeIf { DeviceType.fromKey(it) != null } ?: "auto") }
    // null: unchanged from the router; "": remove; otherwise a new base64 PNG.
    var iconValue by remember(device.mac) { mutableStateOf<String?>(null) }
    var iconError by remember(device.mac) { mutableStateOf<String?>(null) }
    var typeMenu by remember { mutableStateOf(false) }
    var preparing by remember { mutableStateOf(false) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            preparing = true
            val result = iconBase64(context, uri)
            preparing = false
            result.fold(
                onSuccess = { iconValue = it; iconError = null },
                onFailure = { iconError = it.message ?: "Could not read that image. Try another file." },
            )
        }
    }

    val previewBitmap = remember(iconValue, existingIcons) {
        when (val value = iconValue) {
            "" -> null
            null -> null
            else -> runCatching {
                val bytes = Base64.decode(value.replace('-', '+').replace('_', '/'), Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }.getOrNull()
        }
    }
    val hasIcon = iconValue == null && existingIcons[device.mac.lowercase()] != null
    val selectedType = DeviceType.fromKey(typeKey)
    val explanation = when {
        device.isPrivate -> "Privacy mode hides your saved type. Turn it off to change the type."
        typeKey == "auto" -> autoInfo.reason
        typeKey == device.deviceType -> info.reason
        else -> "This choice overrides automatic detection."
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.card,
        titleContentColor = colors.text,
        textContentColor = colors.textSecondary,
        title = { Text("Name and type", style = MaterialTheme.typography.headlineSmall) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { if (it.length <= 40) name = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Name") },
                    placeholder = { Text(info.displayName) },
                    singleLine = true,
                    shape = RoundedCornerShape(8.dp),
                )
                Text(
                    "Leave the name blank to keep automatic naming.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 4.dp),
                )

                Spacer(Modifier.height(14.dp))
                Text("Device type", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Spacer(Modifier.height(6.dp))
                Box {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (device.isPrivate) colors.soft else colors.card)
                            .border(1.dp, colors.lineStrong, RoundedCornerShape(8.dp))
                            .clickable(enabled = !device.isPrivate) { typeMenu = true }
                            .padding(horizontal = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            if (selectedType == null) "Automatic (${autoInfo.kindText})" else selectedType.label,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (device.isPrivate) colors.textTertiary else colors.text,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Icon(Icons.Outlined.ExpandMore, null, tint = colors.textSecondary)
                    }
                    DropdownMenu(
                        expanded = typeMenu && !device.isPrivate,
                        onDismissRequest = { typeMenu = false },
                        modifier = Modifier.heightIn(max = 360.dp),
                    ) {
                        DropdownMenuItem(
                            text = { Text("Automatic (${autoInfo.kindText})") },
                            onClick = { typeKey = "auto"; typeMenu = false },
                        )
                        DeviceType.choices.forEach { type ->
                            DropdownMenuItem(
                                text = { Text(type.label) },
                                onClick = { typeKey = type.key; typeMenu = false },
                            )
                        }
                    }
                }
                Text(
                    explanation,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 6.dp),
                )
                val modelLine = listOfNotNull(
                    info.mdnsModel?.takeIf { it.isNotBlank() }?.let { "Model $it" },
                    info.services.takeIf { it.isNotEmpty() }?.joinToString(", ") { serviceLabel(it) },
                ).joinToString(" · ")
                if (modelLine.isNotBlank()) {
                    Text(
                        modelLine,
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }

                Spacer(Modifier.height(14.dp))
                Text("Icon", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)).background(colors.soft),
                        contentAlignment = Alignment.Center,
                    ) {
                        when {
                            previewBitmap != null -> Image(
                                bitmap = previewBitmap,
                                contentDescription = "Icon preview",
                                modifier = Modifier.size(38.dp),
                                contentScale = ContentScale.Fit,
                            )
                            iconValue == null && hasIcon -> {
                                val bitmap = existingIcons[device.mac.lowercase()]
                                if (bitmap != null) Image(
                                    bitmap = bitmap,
                                    contentDescription = "Icon preview",
                                    modifier = Modifier.size(38.dp),
                                    contentScale = ContentScale.Fit,
                                ) else DeviceAvatar(device, 40.dp)
                            }
                            else -> DeviceAvatar(device, 40.dp)
                        }
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(
                                onClick = { picker.launch("image/*") },
                                enabled = !preparing,
                            ) {
                                Text(
                                    if (preparing) "Preparing…" else if (hasIcon || previewBitmap != null) "Change icon" else "Upload icon",
                                    color = colors.blue,
                                )
                            }
                            if (hasIcon || previewBitmap != null) {
                                TextButton(onClick = { iconValue = ""; iconError = null }, enabled = !preparing) {
                                    Text("Remove", color = colors.textSecondary)
                                }
                            }
                        }
                        val status = iconError ?: when {
                            iconValue == "" -> "Save to use the default icon."
                            iconValue != null -> "Save to use this icon."
                            else -> "PNG, JPEG or WebP up to 5 MB."
                        }
                        Text(status, style = MaterialTheme.typography.bodySmall, color = if (iconError != null) colors.redText else colors.textTertiary)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !preparing,
                onClick = {
                    val chosenType = if (device.isPrivate) null else typeKey
                    onSave(name, chosenType, iconValue)
                },
            ) { Text("Save", color = colors.blue) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel", color = colors.textSecondary) }
        },
    )
}
