package click.orbittodo.android.navigation

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitShellSurface
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import kotlin.reflect.KClass

private val FloatingBarVerticalMargin = 10.dp
private val ShellInnerVerticalPadding = 6.dp
private val MinTabTargetSize = 48.dp
private val TabItemSpacing = 2.dp
private val TabItemHorizontalPadding = 2.dp
private val TabItemVerticalPadding = 6.dp
private val TabContentSpacing = 3.dp
private val TabIconSize = 20.dp
private const val LARGE_FONT_SCALE = 1.3f
private const val ACTIVE_TAB_CONTAINER_ALPHA = 0.13f

internal data class OrbitTabItem(
    val route: Any,
    val routeClass: KClass<*>,
    @StringRes val labelRes: Int,
    val icon: ImageVector,
)

@Composable
internal fun OrbitFloatingTabBar(
    tabs: List<OrbitTabItem>,
    selectedIndex: Int,
    onSelectTab: (OrbitTabItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    val largeText = LocalDensity.current.fontScale >= LARGE_FONT_SCALE
    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(
                    horizontal = if (largeText) OrbitSpacing.xs else OrbitSpacing.md,
                    vertical = FloatingBarVerticalMargin,
                ),
    ) {
        OrbitShellSurface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(OrbitRadius.card),
        ) {
            BoxWithConstraints(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .padding(
                            horizontal = if (largeText) OrbitSpacing.xs else OrbitSpacing.sm,
                            vertical = ShellInnerVerticalPadding,
                        ),
            ) {
                val itemGap = if (largeText) 0.dp else TabItemSpacing
                val minRequiredWidth =
                    MinTabTargetSize * tabs.size +
                        itemGap * (tabs.size - 1).coerceAtLeast(0)
                if (maxWidth < minRequiredWidth) {
                    ScrollableFloatingTabRow(
                        tabs = tabs,
                        selectedIndex = selectedIndex,
                        onSelectTab = onSelectTab,
                    )
                } else {
                    Row(
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .selectableGroup(),
                        horizontalArrangement = Arrangement.spacedBy(itemGap),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        tabs.forEachIndexed { index, tab ->
                            OrbitFloatingTabItem(
                                tab = tab,
                                selected = index == selectedIndex,
                                onClick = { onSelectTab(tab) },
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ScrollableFloatingTabRow(
    tabs: List<OrbitTabItem>,
    selectedIndex: Int,
    onSelectTab: (OrbitTabItem) -> Unit,
) {
    val scrollState = rememberScrollState()
    val itemBounds = remember { mutableStateMapOf<Int, Pair<Int, Int>>() }

    LaunchedEffect(selectedIndex, itemBounds[selectedIndex]) {
        val (startPx, endPx) = itemBounds[selectedIndex] ?: return@LaunchedEffect
        val viewport = scrollState.viewportSize
        if (viewport <= 0) return@LaunchedEffect
        val target =
            when {
                startPx < scrollState.value -> startPx
                endPx > scrollState.value + viewport -> (endPx - viewport).coerceAtLeast(0)
                else -> scrollState.value
            }
        if (target != scrollState.value) {
            scrollState.animateScrollTo(target)
        }
    }

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .horizontalScroll(scrollState)
                .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(TabItemSpacing),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        tabs.forEachIndexed { index, tab ->
            OrbitFloatingTabItem(
                tab = tab,
                selected = index == selectedIndex,
                onClick = { onSelectTab(tab) },
                modifier =
                    Modifier
                        .widthIn(min = MinTabTargetSize)
                        .onGloballyPositioned { coordinates ->
                            val left = coordinates.positionInParent().x.toInt()
                            val right = left + coordinates.size.width
                            itemBounds[index] = left to right
                        },
            )
        }
    }
}

@Composable
private fun OrbitFloatingTabItem(
    tab: OrbitTabItem,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val label = stringResource(tab.labelRes)
    val largeText = LocalDensity.current.fontScale >= LARGE_FONT_SCALE
    val contentColor = if (selected) v2Colors.accent else v2Colors.muted
    val containerColor =
        if (selected) {
            v2Colors.accent.copy(alpha = ACTIVE_TAB_CONTAINER_ALPHA)
        } else {
            Color.Transparent
        }

    Column(
        modifier =
            modifier
                .defaultMinSize(minWidth = MinTabTargetSize, minHeight = MinTabTargetSize)
                .clip(RoundedCornerShape(OrbitSpacing.lg))
                .background(containerColor)
                .selectable(
                    selected = selected,
                    onClick = onClick,
                    role = Role.Tab,
                ).padding(
                    horizontal = if (largeText) 0.dp else TabItemHorizontalPadding,
                    vertical = TabItemVerticalPadding,
                ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(TabContentSpacing, Alignment.CenterVertically),
    ) {
        Icon(
            imageVector = tab.icon,
            contentDescription = null,
            tint = contentColor,
            modifier = Modifier.size(TabIconSize),
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            color = contentColor,
            maxLines = 2,
            softWrap = true,
            textAlign = TextAlign.Center,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
