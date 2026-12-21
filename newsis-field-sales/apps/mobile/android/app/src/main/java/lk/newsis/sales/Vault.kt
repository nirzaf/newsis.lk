package lk.newsis.sales

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal object Vault {
    private const val alias = "lk.newsis.sales.database.v1"
    private const val mode = "AES/GCM/NoPadding"

    // Never replace a missing or unreadable wrapped key for an existing ledger.
    @Synchronized fun open(context: Context, ledger: File): ByteArray {
        val envelope = AtomicFile(File(context.noBackupFilesDir, "field-key.v1"))
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val cipher = Cipher.getInstance(mode)
        val current = keys.getKey(alias, null) as? SecretKey
        if (envelope.baseFile.exists()) {
            val bytes = envelope.readFully()
            check(bytes.size == 60 && current != null)
            cipher.init(Cipher.DECRYPT_MODE, current, GCMParameterSpec(128, bytes, 0, 12))
            return cipher.doFinal(bytes, 12, bytes.size - 12)
        }
        check(!ledger.exists())
        val key = current ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
            generateKey()
        }
        val secret = ByteArray(32).also { SecureRandom().nextBytes(it) }
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val wrapped = cipher.iv + cipher.doFinal(secret)
        val stream = envelope.startWrite()
        try {
            stream.write(wrapped)
            envelope.finishWrite(stream)
        } catch (e: Exception) {
            envelope.failWrite(stream)
            throw e
        }
        return secret
    }
}
