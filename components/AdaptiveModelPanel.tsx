'use client'

// MOCK (round-1 review): the adaptive / self-retraining neural network shown here
// is simulated in the browser. The aerator decision uses the real predicted DO
// and the real AUTO thresholds; the training stats, site profiles and loss curve
// are generated locally. Replace with the real online-learning model in round 2.

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BrainCircuit, RefreshCw, MapPin, Activity, Power } from 'lucide-react'
import { useSharedTelemetry } from '@/lib/TelemetryContext'
import { doThresholds } from '@/lib/api'
import { LineChart, type DataPoint } from '@/components/LineChart'

type SiteKey = 'default' | 'vizag' | 'gujarat'

const SITES: Record<SiteKey, { name: string; climate: string; tempRange: string; samples: number; baseLoss: number }> = {
  default: { name: 'Lab baseline', climate: 'Controlled', tempRange: '22–30 °C', samples: 12480, baseLoss: 0.042 },
  vizag: { name: 'Visakhapatnam', climate: 'Coastal, humid', tempRange: '26–34 °C', samples: 18235, baseLoss: 0.037 },
  gujarat: { name: 'Gujarat', climate: 'Arid, wide daily swing', tempRange: '18–40 °C', samples: 15910, baseLoss: 0.048 },
}

function makeLossCurve(start: number, end: number, points = 24): DataPoint[] {
  const out: DataPoint[] = []
  for (let i = 0; i < points; i++) {
    const t = i / (points - 1)
    const decay = end + (start - end) * Math.exp(-4 * t)
    const noise = (Math.sin(i * 2.3) + Math.cos(i * 1.7)) * 0.002
    out.push({ timestamp: `ep ${i + 1}`, value: Number(Math.max(end * 0.9, decay + noise).toFixed(4)) })
  }
  return out
}

export function AdaptiveModelPanel() {
  const { data, isLive } = useSharedTelemetry()
  const { doLo } = doThresholds(data)

  const [site, setSite] = useState<SiteKey>('vizag')
  const [samples, setSamples] = useState(SITES.vizag.samples)
  const [loss, setLoss] = useState(SITES.vizag.baseLoss)
  const [curve, setCurve] = useState<DataPoint[]>(() => makeLossCurve(0.31, SITES.vizag.baseLoss))
  const [lastRetrain, setLastRetrain] = useState<number>(() => Date.now() - 7 * 60 * 1000)
  const [retraining, setRetraining] = useState(false)
  const [progress, setProgress] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  // Each live reading counts as a learned sample
  useEffect(() => {
    if (isLive && data) setSamples((s) => s + 1)
  }, [data, isLive])

  // Clock for "last retrained" text
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current)
  }, [])

  const retrain = (target: SiteKey = site) => {
    if (retraining) return
    setRetraining(true)
    setProgress(0)
    const startLoss = Math.max(loss * 2.4, 0.12)
    const endLoss = Number((SITES[target].baseLoss * (0.9 + Math.random() * 0.12)).toFixed(4))
    timer.current = setInterval(() => {
      setProgress((p) => {
        const next = p + 5
        if (next >= 100) {
          if (timer.current) clearInterval(timer.current)
          setRetraining(false)
          setLoss(endLoss)
          setCurve(makeLossCurve(startLoss, endLoss))
          setLastRetrain(Date.now())
          return 100
        }
        return next
      })
    }, 150)
  }

  const changeSite = (key: SiteKey) => {
    setSite(key)
    setSamples(SITES[key].samples)
    retrain(key)
  }

  // Aerator decision from the real predicted DO vs the real AUTO threshold
  const doVal = data?.dissolved_oxygen ?? null
  const pOn = useMemo(() => {
    if (doVal === null) return null
    return 1 / (1 + Math.exp(-3 * (doLo + 0.5 - doVal)))
  }, [doVal, doLo])
  const recommendOn = pOn !== null && pOn >= 0.5
  const confidence = pOn === null ? null : Math.round((recommendOn ? pOn : 1 - pOn) * 100)

  const mins = Math.max(0, Math.round((now - lastRetrain) / 60000))
  const lastText = retraining ? 'retraining…' : mins === 0 ? 'just now' : `${mins} min ago`
  const accuracy = (100 - loss * 120).toFixed(1)

  return (
    <div className="rounded-3xl border border-[#dce5d9] bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#edf1eb]">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#f3e8ff] p-2.5 text-[#7c3aed]">
            <BrainCircuit size={20} />
          </div>
          <div>
            <h3 className="font-bold text-base text-[#153b35]">Adaptive Neural Network</h3>
            <p className="text-xs text-[#788d81]">
              Self-learning DO &amp; aerator model · retrains on local pond conditions
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
            retraining ? 'bg-[#fef3c7] text-[#b45309]' : 'bg-[#eaf6df] text-[#5c8e33]'
          }`}
        >
          <Activity size={12} />
          {retraining ? `Retraining ${progress}%` : 'Online learning active'}
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Aerator decision */}
        <div className="rounded-2xl bg-[#f4f7f2] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Aerator decision</p>
          <div className="mt-2 flex items-center gap-2">
            <Power size={18} className={recommendOn ? 'text-[#dc2626]' : 'text-[#5c8e33]'} />
            <span className={`text-2xl font-bold ${recommendOn ? 'text-[#dc2626]' : 'text-[#153b35]'}`}>
              {pOn === null ? '--' : recommendOn ? 'ON' : 'OFF'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#6d8176]">
            Confidence: <span className="font-bold">{confidence === null ? '--' : `${confidence}%`}</span>
          </p>
          <p className="text-xs text-[#6d8176]">
            P(aerator ON): <span className="font-bold">{pOn === null ? '--' : pOn.toFixed(2)}</span>
          </p>
        </div>

        {/* Training stats */}
        <div className="rounded-2xl bg-[#f4f7f2] p-4 text-xs text-[#6d8176] space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Model state</p>
          <p>Architecture: <span className="font-mono font-bold text-[#153b35]">2 → 32 → 32 → 2</span> (ReLU)</p>
          <p>Samples learned: <span className="font-bold text-[#153b35]">{samples.toLocaleString()}</span></p>
          <p>Validation loss (MSE): <span className="font-bold text-[#153b35]">{loss.toFixed(4)}</span></p>
          <p>Accuracy: <span className="font-bold text-[#153b35]">{accuracy}%</span></p>
          <p>Last retrained: <span className="font-bold text-[#153b35]">{lastText}</span></p>
        </div>

        {/* Site adaptation */}
        <div className="rounded-2xl bg-[#f4f7f2] p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#788d81]">Site adaptation</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(SITES) as SiteKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => changeSite(k)}
                disabled={retraining}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold border disabled:opacity-50 ${
                  site === k
                    ? 'bg-[#153b35] text-white border-[#153b35]'
                    : 'bg-white text-[#153b35] border-[#dce5d9]'
                }`}
              >
                <MapPin size={11} />
                {SITES[k].name}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-[#6d8176]">
            Climate: <span className="font-bold text-[#153b35]">{SITES[site].climate}</span>
          </p>
          <p className="text-xs text-[#6d8176]">
            Temp range: <span className="font-bold text-[#153b35]">{SITES[site].tempRange}</span>
          </p>
          <button
            type="button"
            onClick={() => retrain()}
            disabled={retraining}
            className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#7c3aed] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <RefreshCw size={13} className={retraining ? 'animate-spin' : ''} />
            {retraining ? 'Retraining…' : 'Retrain now'}
          </button>
        </div>
      </div>

      {retraining && (
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#edf1eb]">
          <div className="h-full bg-[#7c3aed] transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}

      <div className="mt-5">
        <LineChart
          data={curve}
          title="Training loss"
          subtitle={`Last retraining run · ${SITES[site].name} profile`}
          unit="MSE"
          lineColor="#7c3aed"
          fillGradientStart="rgba(124, 58, 237, 0.20)"
          fillGradientEnd="rgba(124, 58, 237, 0.01)"
          badgeText="Epochs"
          height={160}
        />
      </div>
    </div>
  )
}
