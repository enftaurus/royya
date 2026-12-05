'use client'

/**
 * DO prediction model panel — driven by the REAL model on the backend:
 *   GET  /api/model/insights  → algorithm, trees, training samples, feature importance,
 *                                live prediction breakdown, response curves, farmer-feedback dataset
 *   POST /api/model/predict   → what-if prediction for any temperature / turbidity
 * Only the "site adaptation" story (round-2 roadmap) is presentational.
 */

import React, { useCallback, useEffect, useState } from 'react'
import { BrainCircuit, MapPin, Activity, Power, Sliders, Database, Thermometer, Droplets } from 'lucide-react'
import { useSharedTelemetry } from '@/lib/TelemetryContext'
import { API_BASE_URL, doThresholds } from '@/lib/api'

type Breakdown = {
  temperature: number
  turbidity_sensor_ntu: number
  turbidity_model_ntu: number
  model_raw_do: number
  saturation_do: number
  predicted_do: number
  limiting_factor: 'ml_model' | 'oxygen_saturation' | 'turbidity_monotonic'
  below_threshold: boolean
}

type Insights = {
  model: {
    algorithm: string
    trees: number
    max_depth: number | null
    training_samples: number
    feature_importance: Record<string, number>
    training_mean: Record<string, number>
  }
  pipeline: { turbidity_display_max?: number; turbidity_model_gain?: number; do_low_threshold: number }
  current: Breakdown
  curves_reference?: string
  curves: {
    do_vs_temperature: { x: number; y: number; saturation: number }[]
    do_vs_turbidity: { x: number; y: number }[]
  }
  feedback: { total: number; counts: Record<string, number>; farmer_agreement: number | null }
  readings_received: number
}

const LIMIT_TEXT: Record<Breakdown['limiting_factor'], { title: string; body: string; color: string }> = {
  ml_model: {
    title: 'ML model',
    body: 'Prediction comes straight from the Random Forest.',
    color: '#2563eb',
  },
  oxygen_saturation: {
    title: 'Physics: O₂ saturation cap',
    body: 'Warm water cannot hold more oxygen than this — the model output was capped.',
    color: '#ea580c',
  },
  turbidity_monotonic: {
    title: 'Rule: turbidity never raises DO',
    body: 'Muddier water was lowering DO; the model was kept consistent with that.',
    color: '#7c3aed',
  },
}

const SITES = {
  vizag: { name: 'Visakhapatnam', climate: 'Coastal, humid · 26–34 °C' },
  gujarat: { name: 'Gujarat', climate: 'Arid, wide daily swing · 18–40 °C' },
  lab: { name: 'Lab baseline', climate: 'Controlled · 22–30 °C' },
} as const

/** Small two-series SVG line chart (no extra dependencies). */
function MiniChart({
  points,
  series,
  xLabel,
  threshold,
  xFmt = (v: number) => String(v),
}: {
  points: { x: number; [k: string]: number }[]
  series: { key: string; color: string; dashed?: boolean; label: string }[]
  xLabel: string
  threshold?: number
  xFmt?: (v: number) => string
}) {
  const W = 320, H = 150, P = 26
  if (points.length < 2) return null
  const xs = points.map((p) => p.x)
  const ys = points.flatMap((p) => series.map((s) => p[s.key]))
  const xMin = Math.min(...xs), xMax = Math.max(...xs)
  const yMax = Math.max(10, ...ys), yMin = 0
  const sx = (x: number) => P + ((x - xMin) / (xMax - xMin || 1)) * (W - P * 1.4)
  const sy = (y: number) => H - P - ((y - yMin) / (yMax - yMin || 1)) * (H - P * 1.6)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
      {[0, 5, 10].filter((t) => t <= yMax).map((t) => (
        <g key={t}>
          <line x1={P} x2={W - 6} y1={sy(t)} y2={sy(t)} stroke="#edf1eb" />
          <text x={4} y={sy(t) + 3} fontSize="8" fill="#8a9d90">{t}</text>
        </g>
      ))}
      {threshold !== undefined && (
        <g>
          <line x1={P} x2={W - 6} y1={sy(threshold)} y2={sy(threshold)} stroke="#dc2626" strokeDasharray="3 3" />
          <text x={W - 70} y={sy(threshold) - 3} fontSize="8" fill="#dc2626">aerator ON &lt; {threshold}</text>
        </g>
      )}
      {series.map((s) => (
        <polyline
          key={s.key}
          fill="none"
          stroke={s.color}
          strokeWidth={2}
          strokeDasharray={s.dashed ? '4 3' : undefined}
          points={points.map((p) => `${sx(p.x)},${sy(p[s.key])}`).join(' ')}
        />
      ))}
      <text x={P} y={H - 6} fontSize="8" fill="#8a9d90">{xFmt(xMin)}</text>
      <text x={W - 30} y={H - 6} fontSize="8" fill="#8a9d90">{xFmt(xMax)}</text>
      <text x={W / 2 - 20} y={H - 6} fontSize="8" fill="#5d7266">{xLabel}</text>
      {series.map((s, i) => (
        <g key={s.key + 'l'}>
          <line x1={P + i * 110} x2={P + i * 110 + 14} y1={8} y2={8} stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '4 3' : undefined} />
          <text x={P + i * 110 + 18} y={11} fontSize="8" fill="#5d7266">{s.label}</text>
        </g>
      ))}
    </svg>
  )
}

export function AdaptiveModelPanel() {
  const { data } = useSharedTelemetry()
  const { doLo } = doThresholds(data)
  const [ins, setIns] = useState<Insights | null>(null)
  const [error, setError] = useState(false)
  const [site, setSite] = useState<keyof typeof SITES>('vizag')

  // What-if
  const [wTemp, setWTemp] = useState(28)
  const [wTurb, setWTurb] = useState(10)
  const [wRes, setWRes] = useState<Breakdown | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/api/model/insights`, { cache: 'no-store' })
      if (!r.ok) throw new Error()
      setIns(await r.json())
      setError(false)
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    load()
    const id = setInterval(load, 5000)
    return () => clearInterval(id)
  }, [load])

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${API_BASE_URL}/api/model/predict`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ temperature: wTemp, turbidity: wTurb }),
        })
        if (r.ok) setWRes(await r.json())
      } catch {
        /* backend offline: keep last result */
      }
    }, 150)
    return () => clearTimeout(t)
  }, [wTemp, wTurb])

  const cur = ins?.current
  // No sensor connected yet (and no simulated DO): show the model's typical-pond prediction instead of 0
  const noLiveSensor = ins !== null && ins.readings_received === 0 && !data?.mock_do_enabled
  const doNow = noLiveSensor ? cur?.predicted_do ?? null : data?.dissolved_oxygen ?? cur?.predicted_do ?? null
  const aeratorOn = doNow !== null && doNow < doLo
  const imp = ins?.model.feature_importance ?? {}
  const impTurb = Math.round((imp.turbidity ?? 0) * 100)
  const impTemp = Math.round((imp.water_temperature ?? 0) * 100)
  const lim = cur ? LIMIT_TEXT[cur.limiting_factor] : null

  return (
    <div className="rounded-3xl border border-[#dce5d9] bg-white p-6 shadow-xs space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#edf1eb]">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#f3e8ff] p-2.5 text-[#7c3aed]">
            <BrainCircuit size={20} />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#153b35]">DO Prediction Engine</h3>
            <p className="text-xs text-[#788d81]">
              Hybrid AI: {ins ? `${ins.model.algorithm} · ${ins.model.trees} trees` : 'ML model'} + physics guardrails
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
            error ? 'bg-[#fff0e5] text-[#b55835]' : 'bg-[#eaf6df] text-[#5c8e33]'
          }`}
        >
          <Activity size={12} />
          {error ? 'Model service offline' : 'Live inference'}
        </span>
      </div>

      {/* Row 1: decision · why · facts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#f4f7f2] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">
            Predicted DO → aerator{noLiveSensor ? ' (typical pond, sensor offline)' : ''}
          </p>
          <p className="mt-1 text-3xl font-bold text-[#153b35]">
            {doNow === null ? '--' : doNow.toFixed(2)}
            <span className="ml-1 text-sm font-normal text-[#788d81]">mg/L</span>
          </p>
          <div className="mt-2 flex items-center gap-2">
            <Power size={16} className={aeratorOn ? 'text-[#dc2626]' : 'text-[#5c8e33]'} />
            <span className={`text-sm font-bold ${aeratorOn ? 'text-[#dc2626]' : 'text-[#5c8e33]'}`}>
              {doNow === null ? '--' : aeratorOn ? `Aerator needed (below ${doLo.toFixed(1)})` : 'Oxygen healthy'}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#f4f7f2] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Why this prediction</p>
          {cur ? (
            <>
              <div className="mt-2 space-y-1 text-xs text-[#5d7266] font-mono">
                <p>ML model raw ......... <b className="text-[#153b35]">{cur.model_raw_do.toFixed(2)}</b></p>
                <p>O₂ saturation cap .... <b className="text-[#153b35]">{cur.saturation_do.toFixed(2)}</b></p>
                <p>Final ................ <b className="text-[#153b35]">{cur.predicted_do.toFixed(2)}</b></p>
              </div>
              {lim && (
                <p className="mt-2 text-[11px] leading-snug">
                  <span className="font-bold" style={{ color: lim.color }}>Decided by: {lim.title}. </span>
                  <span className="text-[#6d8176]">{lim.body}</span>
                </p>
              )}
            </>
          ) : (
            <p className="mt-2 text-xs text-[#8a9d90]">Waiting for model…</p>
          )}
        </div>

        <div className="rounded-2xl bg-[#f4f7f2] p-4 text-xs text-[#6d8176] space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Model facts</p>
          <p>Training samples: <b className="text-[#153b35]">{ins ? ins.model.training_samples.toLocaleString() : '--'}</b></p>
          <p>Forest: <b className="text-[#153b35]">{ins ? `${ins.model.trees} trees, depth ${ins.model.max_depth ?? '∞'}` : '--'}</b></p>
          <div>
            <p className="mb-1">What drives DO (feature importance):</p>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#e2ebe2]">
              <div style={{ width: `${impTurb}%` }} className="bg-[#2563eb]" />
              <div style={{ width: `${impTemp}%` }} className="bg-[#ea580c]" />
            </div>
            <p className="mt-1 flex justify-between text-[10px]">
              <span className="text-[#2563eb] font-bold">Turbidity {impTurb}%</span>
              <span className="text-[#ea580c] font-bold">Temperature {impTemp}%</span>
            </p>
          </div>
          <p>Turbidity scale: <b className="text-[#153b35]">0–{ins?.pipeline.turbidity_display_max ?? 80} NTU</b> (model input ×{ins?.pipeline.turbidity_model_gain ?? 5})</p>
        </div>
      </div>

      {/* Row 2: curves */}
      {ins && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#edf1eb] p-4">
            <p className="text-xs font-bold text-[#153b35] flex items-center gap-1.5">
              <Thermometer size={14} className="text-[#ea580c]" /> DO vs water temperature
            </p>
            <p className="text-[10px] text-[#8a9d90] mb-2">
              {ins.curves_reference === 'live' ? 'At the current turbidity' : 'Typical pond (no live sensor)'} · hotter water holds less oxygen
            </p>
            <MiniChart
              points={ins.curves.do_vs_temperature}
              series={[
                { key: 'y', color: '#059669', label: 'Predicted DO' },
                { key: 'saturation', color: '#ea580c', dashed: true, label: 'O₂ saturation' },
              ]}
              xLabel="°C"
              threshold={doLo}
            />
          </div>
          <div className="rounded-2xl border border-[#edf1eb] p-4">
            <p className="text-xs font-bold text-[#153b35] flex items-center gap-1.5">
              <Droplets size={14} className="text-[#2563eb]" /> DO vs turbidity
            </p>
            <p className="text-[10px] text-[#8a9d90] mb-2">
              {ins.curves_reference === 'live' ? 'At the current temperature' : 'Typical pond at 28 °C'} · muddy water blocks light &amp; uses oxygen
            </p>
            <MiniChart
              points={ins.curves.do_vs_turbidity}
              series={[{ key: 'y', color: '#2563eb', label: 'Predicted DO' }]}
              xLabel="NTU (0–80)"
              threshold={doLo}
            />
          </div>
        </div>
      )}

      {/* Row 3: what-if + learning */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#0f2a25] p-5 text-white">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#b8d4c8] flex items-center gap-1.5">
            <Sliders size={12} /> What-if simulator (real model)
          </p>
          <label className="mt-3 block text-xs text-[#b8d4c8]">
            Water temperature: <b className="text-white">{wTemp} °C</b>
            <input type="range" min={10} max={45} value={wTemp} onChange={(e) => setWTemp(+e.target.value)}
              className="mt-1 w-full accent-[#d5f36d]" />
          </label>
          <label className="mt-2 block text-xs text-[#b8d4c8]">
            Turbidity: <b className="text-white">{wTurb} NTU</b>
            <input type="range" min={0} max={80} step={1} value={wTurb} onChange={(e) => setWTurb(+e.target.value)}
              className="mt-1 w-full accent-[#d5f36d]" />
          </label>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <p className="text-[10px] text-[#b8d4c8]">Predicted DO</p>
              <p className="text-4xl font-bold text-[#d5f36d]">
                {wRes ? wRes.predicted_do.toFixed(2) : '--'}
                <span className="ml-1 text-sm font-normal text-[#b8d4c8]">mg/L</span>
              </p>
            </div>
            {wRes && (
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${
                wRes.predicted_do < doLo ? 'bg-[#dc2626] text-white' : 'bg-[#16a34a] text-white'
              }`}>
                {wRes.predicted_do < doLo ? 'Aerator ON + farmer call' : 'No action needed'}
              </span>
            )}
          </div>
          {wRes && (
            <p className="mt-2 text-[11px] text-[#b8d4c8]">
              Decided by: <b className="text-white">{LIMIT_TEXT[wRes.limiting_factor].title}</b>
            </p>
          )}
        </div>

        <div className="rounded-2xl bg-[#f4f7f2] p-5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81] flex items-center gap-1.5">
            <Database size={12} /> Learning from farmers
          </p>
          <p className="mt-2 text-xs text-[#6d8176]">
            Every alert call answer (press 1 / press 2 / decline) is stored with the sensor readings as a labelled
            example for retraining.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white p-2">
              <p className="text-lg font-bold text-[#153b35]">{ins?.feedback.total ?? '--'}</p>
              <p className="text-[10px] text-[#788d81]">labelled calls</p>
            </div>
            <div className="rounded-xl bg-white p-2">
              <p className="text-lg font-bold text-[#153b35]">
                {ins?.feedback.farmer_agreement == null ? '--' : `${Math.round(ins.feedback.farmer_agreement * 100)}%`}
              </p>
              <p className="text-[10px] text-[#788d81]">farmer agreed</p>
            </div>
            <div className="rounded-xl bg-white p-2">
              <p className="text-lg font-bold text-[#153b35]">{ins?.readings_received ?? '--'}</p>
              <p className="text-[10px] text-[#788d81]">readings today</p>
            </div>
          </div>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Site adaptation (round 2)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(SITES) as (keyof typeof SITES)[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setSite(k)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold border ${
                  site === k ? 'bg-[#153b35] text-white border-[#153b35]' : 'bg-white text-[#153b35] border-[#dce5d9]'
                }`}
              >
                <MapPin size={11} />
                {SITES[k].name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[#6d8176]">
            {SITES[site].climate} — the model is fine-tuned per site on its own sensor data and farmer answers.
          </p>
        </div>
      </div>
    </div>
  )
}
