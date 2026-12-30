package lk.newsis.sales

import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import kotlin.random.Random

internal object RetryPolicy {
    const val lease = 120_000L
    const val maxDelay = 900_000L

    fun delay(attempt: Int): Long {
        val base = (15_000L shl (attempt - 1).coerceIn(0, 6)).coerceAtMost(maxDelay)
        return base + Random.nextLong(base / 4)
    }

    private fun httpDate(value: String?): Long? = try {
        value?.let { ZonedDateTime.parse(it, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli() }
    } catch (_: DateTimeParseException) { null }

    // Convert once at receipt time. A manual retry must respect the same server deadline.
    fun retryAfter(value: String?, date: String?, now: Long = System.currentTimeMillis()): Long? {
        val text = value?.trim() ?: return null
        val seconds = text.toLongOrNull()
        val duration = if (seconds != null) {
            if (seconds !in 0..((Long.MAX_VALUE - now) / 1000)) return null
            seconds * 1000
        } else (httpDate(text) ?: return null) - (httpDate(date) ?: now)
        return if (duration > 0) now + duration else null
    }
}
