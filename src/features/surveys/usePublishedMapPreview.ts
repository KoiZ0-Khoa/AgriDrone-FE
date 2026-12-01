import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getMapVersion } from '../baseMaps/api'
import { isReleasedMap, previewUrl, viewerBounds } from '../baseMaps/workflow'
import { ownerGuid } from './ownerOrderWorkflow'
import type { PublishedSurveySummary } from './ownerSurveyResultApi'

export function usePublishedMapPreview(token: string, scopeKey: string, summary: PublishedSurveySummary | undefined) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const { farmId = '', mapVersionId = '' } = summary ?? {}
  const version = useQuery({
    queryKey: ['farm-map-version', scopeKey, farmId, mapVersionId],
    queryFn: ({ signal }) => getMapVersion(token, farmId, mapVersionId, signal),
    enabled: ownerGuid(farmId) && ownerGuid(mapVersionId),
    retry: false,
  })
  const map = !version.isError && version.data && isReleasedMap(version.data.status) ? version.data : undefined
  const bounds = map && viewerBounds({ bounds: map.bounds, plants: [], boundaryGeoJson: null })
  const url = map && bounds ? previewUrl(map.previewUrl) : null
  const image = url && bounds && url !== failedUrl ? { url, bounds } : null

  return {
    image,
    unavailable: !image && (version.isError || version.isSuccess),
    loading: version.isFetching,
    onImageError: setFailedUrl,
    retry: () => {
      setFailedUrl(null)
      void version.refetch()
    },
  }
}

export type PublishedMapPreview = ReturnType<typeof usePublishedMapPreview>
