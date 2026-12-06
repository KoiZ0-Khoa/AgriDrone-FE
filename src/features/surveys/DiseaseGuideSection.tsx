import { Button, Card, Flex } from 'antd'
import { useId, useState } from 'react'
import type { DiseaseGuide } from './plantHealthApi'
import { comboFindingLabel, normalizeComboClassCode } from './resultReviewWorkflow'

function sourceUrl(reference: string) {
  try {
    const url = new URL(reference)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href
  } catch {
    // A source reference can also be a plain-text citation.
  }
}

export function DiseaseGuideSection({ guides, embedded = false, emptyMessage, collapsible = false }: {
  guides?: DiseaseGuide[] | null; embedded?: boolean; emptyMessage?: string; collapsible?: boolean
}) {
  const contentId = useId()
  const [expanded, setExpanded] = useState(false)
  if (!guides?.length && !emptyMessage) return null

  const byClass = new Map<string, DiseaseGuide[]>()
  for (const guide of guides ?? []) {
    const code = normalizeComboClassCode(guide.suspectedClassCode)
    const group = byClass.get(code)
    if (group) group.push(guide)
    else byClass.set(code, [guide])
  }

  const canCollapse = collapsible && byClass.size > 0
  const collapsed = canCollapse && !expanded
  const panelClassName = embedded ? 'workflow-section' : 'resource-panel workflow-section'
  return <section className={collapsed ? `${panelClassName} step-section-collapsed` : panelClassName} aria-label="Hướng dẫn tham khảo">
    <div className="resource-panel-heading">
      <div>
        <strong>Hướng dẫn tham khảo</strong>
        <span>Dành cho các dấu hiệu nghi ngờ được phát hiện. Nội dung tham khảo không thay thế chẩn đoán.</span>
      </div>
      {canCollapse ? <Button size="small" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(current => !current)}>
        {expanded ? 'Thu gọn' : 'Xem hướng dẫn'}
      </Button> : null}
    </div>
    <div id={contentId} hidden={collapsed}>
      {byClass.size ? <Flex vertical gap="small">
        {Array.from(byClass, ([code, group]) => <Card key={code} size="small" title={comboFindingLabel(code)}>
          <Flex vertical gap="middle">
            {group.map(guide => {
              const url = sourceUrl(guide.sourceReference)
              return <div key={`${guide.guidanceId}:${guide.versionNumber}`}>
                <div className="workflow-prewrap">{guide.guidanceText}</div>
                <div className="scope-note workflow-prewrap">
                  Nguồn · {guide.sourceTitle} · {url ? <a href={url} target="_blank" rel="noopener noreferrer">{guide.sourceReference}</a> : guide.sourceReference}
                </div>
              </div>
            })}
          </Flex>
        </Card>)}
      </Flex> : <p className="form-hint">{emptyMessage}</p>}
    </div>
  </section>
}
