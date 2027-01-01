package click.orbittodo.android.core.designsystem.component

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

private const val ICON_SIZE_DP = 24f
private const val ICON_VIEWPORT = 24f
private const val DEFAULT_STROKE_WIDTH = 2f
private const val BRAND_RING_STROKE_WIDTH = 1.75f
private const val BRAND_ORBIT_STROKE_WIDTH = 1.25f

private const val SHIELD_PATH =
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-0.67-0.01C7.5 20.5 4 18 4 13V6" +
        "a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0" +
        "C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"

/**
 * Curated Lucide stroke vectors (lucide-react v0.562.0, ISC license in res/raw/lucide_license.txt)
 * plus the Orbit [BrandMark].
 */
@Suppress("ktlint:standard:property-naming")
object OrbitIcons {
    val Tasks: ImageVector by lazy {
        lucideIcon(
            "Tasks",
            "M13 5h8",
            "M13 12h8",
            "M13 19h8",
            "m3 17 2 2 4-4",
            rectPath(x = 3f, y = 4f, width = 6f, height = 6f, rx = 1f),
        )
    }

    val Calendar: ImageVector by lazy {
        lucideIcon(
            "Calendar",
            "M8 2v4",
            "M16 2v4",
            rectPath(x = 3f, y = 4f, width = 18f, height = 18f, rx = 2f),
            "M3 10h18",
        )
    }

    val Chat: ImageVector by lazy {
        lucideIcon(
            "Chat",
            "M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594" +
                "l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594" +
                "l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594" +
                "l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z",
            "M20 2v4",
            "M22 4h-4",
            circlePath(cx = 4f, cy = 20f, r = 2f),
        )
    }

    val Stats: ImageVector by lazy {
        lucideIcon(
            "Stats",
            "M3 3v16a2 2 0 0 0 2 2h16",
            "M18 17V9",
            "M13 17V5",
            "M8 17v-3",
        )
    }

    val Settings: ImageVector by lazy {
        lucideIcon(
            "Settings",
            "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 " +
                "2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 " +
                "2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 " +
                "2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 " +
                "2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831" +
                "A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915",
            circlePath(cx = 12f, cy = 12f, r = 3f),
        )
    }

    val ArrowLeft: ImageVector by lazy {
        lucideIcon("ArrowLeft", "m12 19-7-7 7-7", "M19 12H5")
    }

    val ChevronRight: ImageVector by lazy {
        lucideIcon("ChevronRight", "m9 18 6-6-6-6")
    }

    val ChevronLeft: ImageVector by lazy {
        lucideIcon("ChevronLeft", "m15 18-6-6 6-6")
    }

    val ChevronDown: ImageVector by lazy {
        lucideIcon("ChevronDown", "m6 9 6 6 6-6")
    }

    val Search: ImageVector by lazy {
        lucideIcon("Search", "m21 21-4.34-4.34", circlePath(cx = 11f, cy = 11f, r = 8f))
    }

    val Plus: ImageVector by lazy {
        lucideIcon("Plus", "M5 12h14", "M12 5v14")
    }

    val Check: ImageVector by lazy {
        lucideIcon("Check", "M20 6 9 17l-5-5")
    }

    val X: ImageVector by lazy {
        lucideIcon("X", "M18 6 6 18", "m6 6 12 12")
    }

    val Clock: ImageVector by lazy {
        lucideIcon("Clock", "M12 6v6l4 2", circlePath(cx = 12f, cy = 12f, r = 10f))
    }

    val Circle: ImageVector by lazy {
        lucideIcon("Circle", circlePath(cx = 12f, cy = 12f, r = 10f))
    }

    val CircleCheck: ImageVector by lazy {
        lucideIcon("CircleCheck", circlePath(cx = 12f, cy = 12f, r = 10f), "m9 12 2 2 4-4")
    }

    val CircleX: ImageVector by lazy {
        lucideIcon(
            "CircleX",
            circlePath(cx = 12f, cy = 12f, r = 10f),
            "m15 9-6 6",
            "m9 9 6 6",
        )
    }

    val Play: ImageVector by lazy {
        lucideIcon(
            "Play",
            "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 0.003 3.458l-12 7A2 2 0 0 1 5 19z",
        )
    }

    val Folder: ImageVector by lazy {
        lucideIcon(
            "Folder",
            "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-0.9" +
                "L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
        )
    }

    val Tag: ImageVector by lazy {
        buildVectorIcon(
            name = "Tag",
            specs =
                listOf(
                    VectorPathSpec(
                        data =
                            "M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172" +
                                "a2 2 0 0 0 0.586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0" +
                                "l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",
                    ),
                    VectorPathSpec(
                        data = circlePath(cx = 7.5f, cy = 7.5f, r = 0.5f),
                        filled = true,
                    ),
                ),
        )
    }

    val Ellipsis: ImageVector by lazy {
        lucideIcon(
            "Ellipsis",
            circlePath(cx = 12f, cy = 12f, r = 1f),
            circlePath(cx = 19f, cy = 12f, r = 1f),
            circlePath(cx = 5f, cy = 12f, r = 1f),
        )
    }

    val Refresh: ImageVector by lazy {
        lucideIcon(
            "Refresh",
            "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",
            "M21 3v5h-5",
            "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",
            "M8 16H3v5",
        )
    }

    val CalendarClock: ImageVector by lazy {
        lucideIcon(
            "CalendarClock",
            "M16 14v2.2l1.6 1",
            "M16 2v4",
            "M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5",
            "M3 10h5",
            "M8 2v4",
            circlePath(cx = 16f, cy = 16f, r = 6f),
        )
    }

    val CalendarPlus: ImageVector by lazy {
        lucideIcon(
            "CalendarPlus",
            "M16 19h6",
            "M16 2v4",
            "M19 16v6",
            "M21 12.598V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.5",
            "M3 10h18",
            "M8 2v4",
        )
    }

    val CalendarEdit: ImageVector by lazy {
        lucideIcon(
            "CalendarEdit",
            "M11 10v4h4",
            "m11 14 1.535-1.605a5 5 0 0 1 8 1.5",
            "M16 2v4",
            "m21 18-1.535 1.605a5 5 0 0 1-8-1.5",
            "M21 22v-4h-4",
            "M21 8.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4.3",
            "M3 10h4",
            "M8 2v4",
        )
    }

    val Trash: ImageVector by lazy {
        lucideIcon(
            "Trash",
            "M10 11v6",
            "M14 11v6",
            "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6",
            "M3 6h18",
            "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
        )
    }

    val Pencil: ImageVector by lazy {
        lucideIcon(
            "Pencil",
            "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174" +
                "a2 2 0 0 0-0.5 0.83l-1.321 4.352a0.5 0.5 0 0 0 0.623 0.622" +
                "l4.353-1.32a2 2 0 0 0 0.83-0.497z",
            "m15 5 4 4",
        )
    }

    val User: ImageVector by lazy {
        lucideIcon(
            "User",
            "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2",
            circlePath(cx = 12f, cy = 7f, r = 4f),
        )
    }

    val Shield: ImageVector by lazy {
        lucideIcon("Shield", SHIELD_PATH)
    }

    val ShieldCheck: ImageVector by lazy {
        lucideIcon("ShieldCheck", SHIELD_PATH, "m9 12 2 2 4-4")
    }

    val Eye: ImageVector by lazy {
        lucideIcon(
            "Eye",
            "M2.062 12.348a1 1 0 0 1 0-0.696 10.75 10.75 0 0 1 19.876 0 " +
                "1 1 0 0 1 0 0.696 10.75 10.75 0 0 1-19.876 0",
            circlePath(cx = 12f, cy = 12f, r = 3f),
        )
    }

    val EyeOff: ImageVector by lazy {
        lucideIcon(
            "EyeOff",
            "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 0.696 " +
                "10.747 10.747 0 0 1-1.444 2.49",
            "M14.084 14.158a3 3 0 0 1-4.242-4.242",
            "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-0.696 " +
                "10.75 10.75 0 0 1 4.446-5.143",
            "m2 2 20 20",
        )
    }

    val Lock: ImageVector by lazy {
        lucideIcon(
            "Lock",
            rectPath(x = 3f, y = 11f, width = 18f, height = 11f, rx = 2f),
            "M7 11V7a5 5 0 0 1 10 0v4",
        )
    }

    val LogOut: ImageVector by lazy {
        lucideIcon(
            "LogOut",
            "m16 17 5-5-5-5",
            "M21 12H9",
            "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4",
        )
    }

    val CloudOff: ImageVector by lazy {
        lucideIcon(
            "CloudOff",
            "m2 2 20 20",
            "M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-0.193",
            "M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07",
        )
    }

    val Info: ImageVector by lazy {
        lucideIcon(
            "Info",
            circlePath(cx = 12f, cy = 12f, r = 10f),
            "M12 16v-4",
            "M12 8h0.01",
        )
    }

    val AlertTriangle: ImageVector by lazy {
        lucideIcon(
            "AlertTriangle",
            "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3",
            "M12 9v4",
            "M12 17h0.01",
        )
    }

    val Sliders: ImageVector by lazy {
        lucideIcon(
            "Sliders",
            "M10 5H3",
            "M12 19H3",
            "M14 3v4",
            "M16 17v4",
            "M21 12h-9",
            "M21 19h-5",
            "M21 5h-7",
            "M8 10v4",
            "M8 12H3",
        )
    }

    val Key: ImageVector by lazy {
        lucideIcon(
            "Key",
            "m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4",
            "m21 2-9.6 9.6",
            circlePath(cx = 7.5f, cy = 15.5f, r = 5.5f),
        )
    }

    val Sun: ImageVector by lazy {
        lucideIcon(
            "Sun",
            circlePath(cx = 12f, cy = 12f, r = 4f),
            "M12 2v2",
            "M12 20v2",
            "m4.93 4.93 1.41 1.41",
            "m17.66 17.66 1.41 1.41",
            "M2 12h2",
            "M20 12h2",
            "m6.34 17.66-1.41 1.41",
            "m19.07 4.93-1.41 1.41",
        )
    }

    val Moon: ImageVector by lazy {
        lucideIcon(
            "Moon",
            "M20.985 12.486a9 9 0 1 1-9.473-9.472" +
                "c0.405-0.022 0.617 0.46 0.402 0.803a6 6 0 0 0 8.268 8.268" +
                "c0.344-0.215 0.825-0.004 0.803 0.401",
        )
    }

    val Languages: ImageVector by lazy {
        lucideIcon(
            "Languages",
            "m5 8 6 6",
            "m4 14 6-6 2-3",
            "M2 5h12",
            "M7 2h1",
            "m22 22-5-10-5 10",
            "M14 18h6",
        )
    }

    val BrandMark: ImageVector by lazy {
        buildVectorIcon(
            name = "BrandMark",
            specs =
                listOf(
                    VectorPathSpec(
                        data = "M15.06 7.19 A5.62 5.62 0 1 0 17.69 10",
                        strokeWidth = BRAND_RING_STROKE_WIDTH,
                    ),
                    VectorPathSpec(
                        data =
                            "M18.12 9 C20.38 8.88 21.38 9.19 21.06 10.31 " +
                                "C20.62 11.94 17.5 13.88 13.44 15.44 " +
                                "C9.25 17.06 5.25 17.75 3.62 17.25 " +
                                "C2.5 16.88 2.81 15.69 5.19 14.31",
                        strokeWidth = BRAND_ORBIT_STROKE_WIDTH,
                    ),
                    VectorPathSpec(
                        data = circlePath(cx = 16.5f, cy = 8.44f, r = 1.31f),
                        filled = true,
                        stroked = false,
                    ),
                    VectorPathSpec(
                        data = "M9.81 12.69 L11.12 14 L13.81 11.44",
                        strokeWidth = BRAND_RING_STROKE_WIDTH,
                    ),
                ),
        )
    }
}

private data class VectorPathSpec(
    val data: String,
    val strokeWidth: Float = DEFAULT_STROKE_WIDTH,
    val filled: Boolean = false,
    val stroked: Boolean = true,
)

private fun lucideIcon(
    name: String,
    vararg paths: String,
): ImageVector = buildVectorIcon(name = name, specs = paths.map { VectorPathSpec(data = it) })

private fun buildVectorIcon(
    name: String,
    specs: List<VectorPathSpec>,
): ImageVector {
    val builder =
        ImageVector.Builder(
            name = name,
            defaultWidth = ICON_SIZE_DP.dp,
            defaultHeight = ICON_SIZE_DP.dp,
            viewportWidth = ICON_VIEWPORT,
            viewportHeight = ICON_VIEWPORT,
        )
    for (spec in specs) {
        builder.addPath(
            pathData = PathParser().parsePathString(spec.data).toNodes(),
            fill = if (spec.filled) SolidColor(Color.Black) else null,
            stroke = if (spec.stroked) SolidColor(Color.Black) else null,
            strokeLineWidth = if (spec.stroked) spec.strokeWidth else 0f,
            strokeLineCap = StrokeCap.Round,
            strokeLineJoin = StrokeJoin.Round,
        )
    }
    return builder.build()
}

private fun circlePath(
    cx: Float,
    cy: Float,
    r: Float,
): String {
    val diameter = r * 2f
    return "M${cx - r} $cy a$r $r 0 1 0 $diameter 0 a$r $r 0 1 0 ${-diameter} 0 z"
}

private fun rectPath(
    x: Float,
    y: Float,
    width: Float,
    height: Float,
    rx: Float,
): String {
    val right = x + width
    val bottom = y + height
    return "M${x + rx} $y H${right - rx} A$rx $rx 0 0 1 $right ${y + rx} " +
        "V${bottom - rx} A$rx $rx 0 0 1 ${right - rx} $bottom " +
        "H${x + rx} A$rx $rx 0 0 1 $x ${bottom - rx} " +
        "V${y + rx} A$rx $rx 0 0 1 ${x + rx} $y Z"
}
