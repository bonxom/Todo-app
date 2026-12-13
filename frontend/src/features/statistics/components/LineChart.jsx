import { workspaceTranslate } from "@/features/tasks/utils/workspaceTranslation";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/shared/theme/theme";
import { useMemo, useState } from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";
import {
  formatUtcDateLabel,
  getDateKeysInRange,
  getLocalTodayKey,
  shiftUtcDateKey,
} from "./statsUtils";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

const QUICK_RANGES = [7, 14, 30, 90];
const COMPLETED_FILL = "rgba(47, 125, 90, 0.12)";
const GIVEN_UP_FILL = "rgba(178, 85, 71, 0.08)";

const formatRangeLabel = (startDate, endDate) => {
  const startLabel = formatUtcDateLabel(startDate, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const endLabel = formatUtcDateLabel(endDate, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return workspaceTranslate("messages.v0ToV1", {
    v0: startLabel,
    v1: endLabel,
  });
};

const isQuickRangeActive = (days, startDate, endDate, todayKey) => {
  return (
    endDate === todayKey && startDate === shiftUtcDateKey(todayKey, -(days - 1))
  );
};

const LineChart = ({ dailyStats }) => {
  const { t } = useTranslation("workspace");

  const { theme } = useTheme();
  const completedColor = theme === "dark" ? "#8ad3ac" : "#2f7d5a";
  const givenUpColor = theme === "dark" ? "#f0a99e" : "#b25547";
  const axisText = theme === "dark" ? "#a7b8cd" : "#667085";
  const gridColor = theme === "dark" ? "#344459" : "rgba(31, 35, 40, 0.08)";
  const todayKey = getLocalTodayKey();
  const [startDate, setStartDate] = useState(() =>
    shiftUtcDateKey(todayKey, -29),
  );
  const [endDate, setEndDate] = useState(todayKey);

  const chartData = useMemo(() => {
    if (!dailyStats || dailyStats.length === 0) {
      return {
        labels: [],
        datasets: [],
        dateKeys: [],
      };
    }

    const dataMap = new Map();
    dailyStats.forEach((stat) => {
      if (stat.dateKey) {
        dataMap.set(stat.dateKey, stat);
      }
    });

    const allDates = getDateKeysInRange(startDate, endDate);
    const labels = [];
    const dateKeys = [];
    const completed = [];
    const givenUp = [];

    allDates.forEach((dateKey) => {
      const stat = dataMap.get(dateKey);

      dateKeys.push(dateKey);
      labels.push(
        formatUtcDateLabel(dateKey, { month: "short", day: "numeric" }),
      );
      completed.push(stat?.completedTasks || 0);
      givenUp.push(stat?.givenUpTasks || 0);
    });

    return {
      labels,
      dateKeys,
      datasets: [
        {
          label: t("completedTasks"),
          data: completed,
          borderColor: completedColor,
          backgroundColor: COMPLETED_FILL,
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointBackgroundColor: completedColor,
          pointBorderColor: "#fff",
          pointBorderWidth: 1.5,
        },
        {
          label: t("givenUpTasks"),
          data: givenUp,
          borderColor: givenUpColor,
          backgroundColor: GIVEN_UP_FILL,
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
          pointBackgroundColor: givenUpColor,
          pointBorderColor: "#fff",
          pointBorderWidth: 1.5,
        },
      ],
    };
  }, [dailyStats, startDate, endDate, completedColor, givenUpColor, t]);

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: true,
          position: "bottom",
          labels: {
            usePointStyle: true,
            boxWidth: 8,
            boxHeight: 8,
            padding: 18,
            color: axisText,
            font: {
              size: 12,
              weight: "600",
            },
          },
        },
        tooltip: {
          mode: "index",
          intersect: false,
          backgroundColor: "rgba(31, 35, 40, 0.92)",
          padding: 10,
          titleColor: "#fff",
          bodyColor: "#fff",
          borderColor: "rgba(255, 255, 255, 0.08)",
          borderWidth: 1,
          callbacks: {
            title: (tooltipItems) => {
              const item = tooltipItems[0];
              const dateKey = chartData.dateKeys[item.dataIndex];

              return dateKey
                ? formatUtcDateLabel(dateKey, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : item.label;
            },
          },
        },
      },
      scales: {
        x: {
          grid: {
            display: false,
            drawBorder: false,
          },
          ticks: {
            color: axisText,
            font: {
              size: 11,
            },
            maxRotation: 0,
            autoSkipPadding: 14,
          },
        },
        y: {
          beginAtZero: true,
          grid: {
            color: gridColor,
            drawBorder: false,
          },
          ticks: {
            color: axisText,
            font: {
              size: 11,
            },
            precision: 0,
          },
        },
      },
      interaction: {
        mode: "nearest",
        axis: "x",
        intersect: false,
      },
    }),
    [chartData.dateKeys, axisText, gridColor],
  );

  const setQuickRange = (days) => {
    const nextEndDate = getLocalTodayKey();
    setStartDate(shiftUtcDateKey(nextEndDate, -(days - 1)));
    setEndDate(nextEndDate);
  };

  const rangeLabel = formatRangeLabel(startDate, endDate);
  const hasNoData = chartData.labels.length === 0;

  return (
    <section
      className="statistics-card [background:var(--color-surface)] [border:1px_solid_var(--color-line)] rounded-[14px] p-[24px]
      min-w-[0] [&_h2]:text-[15px] [&_h2]:[font-weight:600] [&_h2]:[letter-spacing:-0.015em] [&_h3]:text-[15px]
      [&_h3]:[font-weight:600] [&_h3]:[letter-spacing:-0.015em]
      [@media(max-width:700px)]:p-[20px] statistics-trend"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-[color:var(--color-text)]">
            {t("completionTrend")}
          </h2>
        </div>
        <span className="statistics-range-label text-[11px] text-[var(--color-text-muted)] pt-[4px]">
          {rangeLabel}
        </span>
      </div>

      <div className="statistics-trend-controls flex justify-between items-center flex-wrap gap-[16px] mt-[23px] pt-[18px] [border-top:1px_solid_var(--color-line)]">
        <div className="statistics-date-inputs flex gap-[16px] [@media(max-width:700px)]:flex-wrap [@media(max-width:700px)]:gap-[10px]">
          <label className="statistics-date-field flex items-center gap-[8px] text-[11px] text-[var(--color-text-muted)]">
            <span>{t("from")}</span>
            <input
              type="date"
              name="stats_range_start"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              max={endDate}
              className="statistics-date-input w-[133px] p-[8px] [border:1px_solid_var(--color-line)] rounded-[7px] [background:var(--color-surface)] [@media(max-width:700px)]:w-[122px]"
              autoComplete="off"
            />
          </label>

          <label className="statistics-date-field flex items-center gap-[8px] text-[11px] text-[var(--color-text-muted)]">
            <span>{t("to")}</span>
            <input
              type="date"
              name="stats_range_end"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              min={startDate}
              max={todayKey}
              className="statistics-date-input w-[133px] p-[8px] [border:1px_solid_var(--color-line)] rounded-[7px] [background:var(--color-surface)] [@media(max-width:700px)]:w-[122px]"
              autoComplete="off"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {QUICK_RANGES.map((days) => {
            const isActive = isQuickRangeActive(
              days,
              startDate,
              endDate,
              todayKey,
            );

            return (
              <button
                key={days}
                type="button"
                onClick={() => setQuickRange(days)}
                aria-pressed={isActive}
                className={`inline-flex min-h-[2.25rem] items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-[background-color,border-color,color] duration-150 ${
                  isActive
                    ? "border-transparent bg-[var(--color-accent-soft)] text-[color:var(--color-accent)]"
                    : "border-[color:var(--color-line)] bg-[var(--color-surface)] text-[color:var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[color:var(--color-text)]"
                }`}
              >
                {days} {t("days")}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-6">
        {hasNoData ? (
          <div
            className="flex h-[245px] items-center justify-center rounded-[12px] border border-dashed
            border-[color:var(--color-line)] bg-[var(--color-surface-muted)] px-4 text-sm
            text-[color:var(--color-text-muted)]"
          >
            {t("noTrendDataAvailableForThisDateRange")}
          </div>
        ) : (
          <div className="statistics-chart relative h-[245px]">
            <Line
              data={chartData}
              options={options}
              role="img"
              aria-label={t("messages.dailyCompletedAndGivenUpTasksV0", {
                v0: rangeLabel,
              })}
            />
          </div>
        )}
      </div>
    </section>
  );
};

export default LineChart;
