package click.orbittodo.android.core.data

import click.orbittodo.android.core.data.session.WorkspaceSession
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class WorkspaceSessionTest {
    @Test
    fun `same owner and revision are equal`() {
        assertEquals(WorkspaceSession("a", 1), WorkspaceSession("a", 1))
    }

    @Test
    fun `different revision for the same owner is not equal`() {
        val old = WorkspaceSession("a", 1)
        assertNotEquals(old, WorkspaceSession("a", 2))
    }

    @Test
    fun `different owner for the same revision is not equal`() {
        val old = WorkspaceSession("a", 1)
        assertNotEquals(old, WorkspaceSession("b", 1))
    }
}
