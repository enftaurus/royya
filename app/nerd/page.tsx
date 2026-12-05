'use client'

import React from 'react'
import { useSharedTelemetry } from '@/lib/TelemetryContext'
import { NerdOverview } from '@/components/nerd/NerdOverview'

export default function NerdOverviewPage() {
  const {
    data,
    isLive,
    lastUpdated,
    tempHistory,
    turbidityHistory,
    doHistory,
    refreshData,
    mockDoEnabled,
    mockDoValue,
    updateMockDo,
    updateMode,
  } = useSharedTelemetry()

  return (
    <NerdOverview
      data={data}
      isLive={isLive}
      lastUpdated={lastUpdated}
      tempHistory={tempHistory}
      turbidityHistory={turbidityHistory}
      doHistory={doHistory}
      onRefresh={refreshData}
      mockDoEnabled={mockDoEnabled}
      mockDoValue={mockDoValue}
      onUpdateMockDo={updateMockDo}
      onUpdateMode={updateMode}
    />
  )
}
