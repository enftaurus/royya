'use client'

import React, { useEffect, useState } from 'react'
import { Sliders, Check } from 'lucide-react'
import { useSharedTelemetry } from '@/lib/TelemetryContext'
import { doThresholds, setDoThresholds, ApiError } from '@/lib/api'

/**
 * Lets the user set the DO levels AUTO mode uses:
 * aerator turns ON below "ON level" and OFF above "OFF level".
 */
export function ThresholdEditor({ language = 'EN' }: { language?: 'EN' | 'తెలుగు' }) {
  const isTe = language === 'తెలుగు'
  const { data, refreshData } = useSharedTelemetry()
  const { doLo, doHi } = doThresholds(data)

  const [low, setLow] = useState(doLo.toString())
  const [high, setHigh] = useState(doHi.toString())
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // Follow the backend's values until the user starts editing
  useEffect(() => {
    if (!dirty) {
      setLow(doLo.toString())
      setHigh(doHi.toString())
    }
  }, [doLo, doHi, dirty])

  const lowNum = parseFloat(low)
  const highNum = parseFloat(high)
  const invalid =
    !Number.isFinite(lowNum) ||
    !Number.isFinite(highNum) ||
    lowNum <= 0 ||
    highNum >= 20 ||
    highNum <= lowNum

  const save = async () => {
    if (invalid) return
    setSaving(true)
    setMessage(null)
    try {
      const res = await setDoThresholds(lowNum, highNum)
      setDirty(false)
      setMessage({
        ok: true,
        text: isTe
          ? `సేవ్ అయింది: ${res.do_low} కంటే తక్కువ అయితే ఆన్, ${res.do_recovery} కంటే ఎక్కువ అయితే ఆఫ్`
          : `Saved: aerator ON below ${res.do_low} mg/L, OFF above ${res.do_recovery} mg/L`,
      })
      refreshData()
    } catch (err) {
      setMessage({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Could not save thresholds',
      })
    } finally {
      setSaving(false)
    }
  }

  const inputClass =
    'mt-1 w-full rounded-xl border border-[#dce5d9] bg-[#f9faf7] px-3 py-2 text-lg font-bold text-[#153b35] focus:border-[#153b35] focus:outline-none'

  return (
    <div className="rounded-3xl border border-[#dce5d9] bg-white p-6 shadow-xs">
      <div className="flex items-center gap-3 pb-4 border-b border-[#edf1eb]">
        <div className="rounded-xl bg-[#ecfdf5] p-2.5 text-[#059669]">
          <Sliders size={20} />
        </div>
        <div>
          <h3 className="font-bold text-base text-[#153b35]">
            {isTe ? 'ఎరేటర్ ఆటో స్థాయిలు' : 'Aerator AUTO levels'}
          </h3>
          <p className="text-xs text-[#788d81]">
            {isTe
              ? 'ఆటో మోడ్‌లో ఎరేటర్ ఎప్పుడు ఆన్/ఆఫ్ అవ్వాలో సెట్ చేయండి'
              : 'Set the dissolved oxygen levels at which AUTO mode switches the aerator'}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className="text-xs font-semibold text-[#ea580c]">
            {isTe ? 'ఆన్ చేయండి — DO దీని కంటే తక్కువ (mg/L)' : 'Turn ON when DO falls below (mg/L)'}
          </span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="19.9"
            value={low}
            onChange={(e) => {
              setLow(e.target.value)
              setDirty(true)
            }}
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-[#059669]">
            {isTe ? 'ఆఫ్ చేయండి — DO దీని కంటే ఎక్కువ (mg/L)' : 'Turn OFF when DO rises above (mg/L)'}
          </span>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="19.9"
            value={high}
            onChange={(e) => {
              setHigh(e.target.value)
              setDirty(true)
            }}
            className={inputClass}
          />
        </label>
      </div>

      {invalid && (
        <p className="mt-3 text-xs text-[#b55835]">
          {isTe
            ? 'ఆఫ్ స్థాయి ఆన్ స్థాయి కంటే ఎక్కువగా ఉండాలి (0–20 mg/L మధ్య).'
            : 'The OFF level must be higher than the ON level (both between 0 and 20 mg/L).'}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={invalid || saving || !dirty}
          className="inline-flex items-center gap-2 rounded-xl bg-[#153b35] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
        >
          <Check size={16} />
          {saving ? (isTe ? 'సేవ్ అవుతోంది…' : 'Saving…') : isTe ? 'సేవ్ చేయండి' : 'Save levels'}
        </button>
        {message && (
          <span className={`text-xs font-semibold ${message.ok ? 'text-[#5c8e33]' : 'text-[#b55835]'}`}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}
