package dev.rohitm.lookout.feature.login

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.Address
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.LookoutWordmark
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.PrimaryButton
import dev.rohitm.lookout.ui.theme.LookoutTheme
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(repository: LookoutRepository) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var address by rememberSaveable { mutableStateOf("192.168.1.1:8080") }
    var key by rememberSaveable { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    var connecting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // The field is prefilled with the usual lookout address so a first sign-in only needs the key.
    // A cleared field is not silently replaced: it disables Connect rather than sending the key
    // to an address the person did not name.
    val canSubmit = address.isNotBlank() && key.isNotBlank() && !connecting

    fun submit() {
        if (!canSubmit) return
        scope.launch {
            connecting = true
            error = null
            val outcome = repository.login(address, key)
            if (!outcome.ok) error = outcome.message
            connecting = false
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(colors.page)) {
        val wide = maxWidth >= 600.dp
        Column(
            modifier = Modifier
                .align(if (wide) Alignment.Center else Alignment.TopCenter)
                .widthIn(max = 520.dp)
                .then(if (wide) Modifier.heightIn(max = maxHeight) else Modifier.fillMaxSize())
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
        Spacer(Modifier.height(30.dp))
        LookoutWordmark(size = 40.dp)
        Spacer(Modifier.height(30.dp))
        Text(
            "Connect to your router",
            style = MaterialTheme.typography.headlineLarge,
            color = colors.text,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            "Sign in with the address lookout runs on and the access key from the router.",
            style = MaterialTheme.typography.bodyMedium,
            color = colors.textSecondary,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 8.dp),
        )
        Spacer(Modifier.height(24.dp))
        Panel(modifier = Modifier.fillMaxWidth()) {
            Text("Router address", style = MaterialTheme.typography.labelLarge, color = colors.text)
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                placeholder = { Text("192.168.1.1:8080", color = colors.textTertiary) },
                leadingIcon = { Icon(Icons.Outlined.Dns, null, tint = colors.textTertiary, modifier = Modifier.size(18.dp)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
                shape = RoundedCornerShape(8.dp),
                colors = fieldColors(),
                textStyle = MaterialTheme.typography.bodyLarge,
            )
            Spacer(Modifier.height(16.dp))
            Text("Access key", style = MaterialTheme.typography.labelLarge, color = colors.text)
            Spacer(Modifier.height(6.dp))
            OutlinedTextField(
                value = key,
                onValueChange = { key = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                placeholder = { Text("From lookout key on the router", color = colors.textTertiary) },
                leadingIcon = { Icon(Icons.Outlined.Key, null, tint = colors.textTertiary, modifier = Modifier.size(18.dp)) },
                trailingIcon = {
                    IconButton(onClick = { reveal = !reveal }) {
                        Icon(
                            if (reveal) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                            if (reveal) "Hide access key" else "Show access key",
                            tint = colors.textTertiary,
                            modifier = Modifier.size(19.dp),
                        )
                    }
                },
                visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { submit() }),
                shape = RoundedCornerShape(8.dp),
                colors = fieldColors(),
                textStyle = MaterialTheme.typography.bodyLarge,
            )
            if (error != null) {
                Spacer(Modifier.height(14.dp))
                ErrorNotice(error!!)
            }
            Spacer(Modifier.height(18.dp))
            PrimaryButton(
                text = if (connecting) "Connecting…" else "Connect",
                onClick = { submit() },
                enabled = canSubmit,
                modifier = Modifier.fillMaxWidth().height(44.dp),
            )
            if (connecting) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CircularProgressIndicator(Modifier.size(15.dp), strokeWidth = 1.7.dp, color = colors.textTertiary)
                    Spacer(Modifier.size(8.dp))
                    Text("Trying the address you entered", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(
            "The key stays on this device, encrypted. lookout has no cloud account.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = LookoutTheme.colors.blue,
    unfocusedBorderColor = LookoutTheme.colors.lineStrong,
    focusedContainerColor = LookoutTheme.colors.soft.copy(alpha = 0.45f),
    unfocusedContainerColor = LookoutTheme.colors.soft.copy(alpha = 0.45f),
    cursorColor = LookoutTheme.colors.blue,
    focusedTextColor = LookoutTheme.colors.text,
    unfocusedTextColor = LookoutTheme.colors.text,
    focusedLabelColor = LookoutTheme.colors.blue,
    unfocusedLabelColor = LookoutTheme.colors.textSecondary,
)