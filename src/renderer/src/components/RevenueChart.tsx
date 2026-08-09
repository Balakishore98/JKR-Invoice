import { useState } from 'react'
import { formatCurrency, monthLabel } from '../lib/format'

export interface RevenuePoint {
  month: string
  total: number
}

interface RevenueChartProps {
  data: RevenuePoint[]
}

const HEIGHT = 210
const AXIS_BAND = 26
// The topmost gridline label is centred on its line, so without headroom its
// upper half is cut off by the viewBox.
const TOP_PAD = 10
const LEFT_GUTTER = 56
const BAR_MAX = 24 // never fill the slot; the leftover band is air
const BAR_GAP = 2 // surface gap between adjacent bars

/** Rounds an axis maximum up to a clean 1/2/5 × 10ⁿ step. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const normalised = value / magnitude
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10
  return step * magnitude
}

function compact(value: number): string {
  if (value >= 10000000) return `${(value / 10000000).toFixed(1)}Cr`
  if (value >= 100000) return `${(value / 100000).toFixed(1)}L`
  if (value >= 1000) return `${Math.round(value / 1000)}K`
  return String(Math.round(value))
}

/**
 * Revenue by month. A single series, so it takes one hue and needs no legend —
 * the card title says what is plotted. Values are carried by the y-axis and the
 * hover tooltip rather than a number on every bar, and the same figures are
 * available in the table view beneath.
 */
export function RevenueChart({ data }: RevenueChartProps): JSX.Element {
  const [hover, setHover] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)

  if (data.length === 0) {
    return <div className="empty">No revenue recorded yet.</div>
  }

  const width = 760
  const plotHeight = HEIGHT - AXIS_BAND - TOP_PAD
  const max = niceCeiling(Math.max(...data.map((d) => d.total)))
  const band = (width - LEFT_GUTTER) / data.length
  const barWidth = Math.min(BAR_MAX, band - BAR_GAP * 2)

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => max * fraction)
  const y = (value: number): number => TOP_PAD + plotHeight - (value / max) * plotHeight

  const active = hover !== null ? data[hover] : null
  const activeX = hover !== null ? LEFT_GUTTER + band * hover + band / 2 : 0

  return (
    <>
      <div className="chart-frame">
        <svg
          className="chart"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label="Revenue by month"
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                className="grid-line"
                x1={LEFT_GUTTER}
                x2={width}
                y1={y(tick) + 0.5}
                y2={y(tick) + 0.5}
              />
              <text className="axis-text" x={LEFT_GUTTER - 8} y={y(tick) + 3.5} textAnchor="end">
                {compact(tick)}
              </text>
            </g>
          ))}

          {data.map((point, index) => {
            const baseline = TOP_PAD + plotHeight
            const barHeight = Math.max(2, baseline - y(point.total))
            const x = LEFT_GUTTER + band * index + (band - barWidth) / 2
            return (
              <g key={point.month} className={hover === index ? 'col on' : 'col'}>
                {/* Hit area spans the whole band so the target is comfortable. */}
                <rect
                  className="bar-hit"
                  x={LEFT_GUTTER + band * index}
                  y={TOP_PAD}
                  width={band}
                  height={plotHeight}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                />
                {/* Rounded data-end, square at the baseline. */}
                <path
                  className="bar"
                  d={`M${x},${baseline}
                      L${x},${baseline - barHeight + 4}
                      Q${x},${baseline - barHeight} ${x + 4},${baseline - barHeight}
                      L${x + barWidth - 4},${baseline - barHeight}
                      Q${x + barWidth},${baseline - barHeight} ${x + barWidth},${baseline - barHeight + 4}
                      L${x + barWidth},${baseline} Z`}
                />
                <text
                  className="axis-text"
                  x={LEFT_GUTTER + band * index + band / 2}
                  y={TOP_PAD + plotHeight + 16}
                  textAnchor="middle"
                >
                  {monthLabel(point.month)}
                </text>
              </g>
            )
          })}

          <line
            className="grid-line"
            x1={LEFT_GUTTER}
            x2={width}
            y1={TOP_PAD + plotHeight + 0.5}
            y2={TOP_PAD + plotHeight + 0.5}
          />
        </svg>

        {active && (
          <div
            className="chart-tooltip"
            style={{ left: `${(activeX / width) * 100}%`, top: `${y(active.total) - 6}px` }}
          >
            <div className="t-label">{monthLabel(active.month)}</div>
            <div className="t-value">Rs. {formatCurrency(active.total)}</div>
          </div>
        )}
      </div>

      <div style={{ marginTop: 10 }}>
        <button className="small ghost" onClick={() => setShowTable((current) => !current)}>
          {showTable ? 'Hide table' : 'View as table'}
        </button>
      </div>

      {showTable && (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {data.map((point) => (
                <tr key={point.month}>
                  <td>{monthLabel(point.month)}</td>
                  <td className="num">{formatCurrency(point.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
