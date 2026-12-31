package click.orbittodo.android.core.common

import click.orbittodo.android.core.model.OrbitError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class AppResultTest {
    @Test
    fun `map transforms success data and preserves failure error`() {
        val success: AppResult<Int> = AppResult.Success(21)
        val mappedSuccess = success.map { it * 2 }

        assertEquals(AppResult.Success(42), mappedSuccess)
        assertEquals(42, mappedSuccess.getOrNull())
        assertNull(mappedSuccess.errorOrNull())

        val error = OrbitError.Network("No connection")
        val failure: AppResult<Int> = AppResult.Failure(error)
        var transformInvoked = false
        val mappedFailure =
            failure.map {
                transformInvoked = true
                it * 2
            }

        assertFalse(transformInvoked)
        assertEquals(AppResult.Failure(error), mappedFailure)
        assertNull(mappedFailure.getOrNull())
        assertSame(error, mappedFailure.errorOrNull())
    }

    @Test
    fun `onSuccess invokes callback only for success and returns original result`() {
        val success = AppResult.Success("orbit")
        var captured: String? = null
        val returned = success.onSuccess { captured = it }

        assertEquals("orbit", captured)
        assertSame(success, returned)

        val failure: AppResult<String> = AppResult.Failure(OrbitError.Unauthorized("Expired"))
        var invoked = false
        val returnedFailure = failure.onSuccess { invoked = true }

        assertFalse(invoked)
        assertSame(failure, returnedFailure)
    }

    @Test
    fun `onFailure invokes callback only for failure and returns original result`() {
        val error = OrbitError.Forbidden("Admin only")
        val failure: AppResult<String> = AppResult.Failure(error)
        var captured: OrbitError? = null
        val returned = failure.onFailure { captured = it }

        assertSame(error, captured)
        assertSame(failure, returned)

        val success = AppResult.Success("ok")
        var invoked = false
        val returnedSuccess = success.onFailure { invoked = true }

        assertFalse(invoked)
        assertSame(success, returnedSuccess)
    }

    @Test
    fun `system time provider returns positive epoch millis and non-blank zone id`() {
        val provider: TimeProvider = SystemTimeProvider()

        assertTrue(provider.nowEpochMillis() > 0L)
        assertTrue(provider.defaultZoneId().isNotBlank())
    }
}
