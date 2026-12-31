import { ThunderboltOutlined } from '@ant-design/icons'
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Alert, App, Button, Modal, Table, Tag } from 'antd'
import { useState } from 'react'
import { ApiError } from '../../api/client'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import type { Action } from '../../management/actions'
import {
  activationAction, computeQuickBootstrapPreview, createServiceAction, evaluateCommercialState,
  isEffective, quickBootstrapCommercialPolicies, revisionAction, serviceNames,
  syncServiceContentBundle,
} from './commercialPolicyActions'
import {
  commercialPoliciesKey, serviceCodes, type CommercialPolicies,
} from './commercialPoliciesApi'
import type { PricingSectionResponse } from './pricingApi'
import { serviceLabels, workflowError } from './workflow'

type ServicesOperationsTabProps = {
  token: string
  query: UseQueryResult<CommercialPolicies>
  servicePricing?: PricingSectionResponse<'service-pricing'>
  operationalWindows?: PricingSectionResponse<'operational-windows'>
  onGoToPricing: () => void
}

const onOff = (value: boolean) => value ? 'Bật' : 'Tắt'
const formatVnd = (value: number) => `${value.toLocaleString('vi-VN')} đ`

export function ServicesOperationsTab({
  token,
  query,
  servicePricing,
  operationalWindows,
  onGoToPricing,
}: ServicesOperationsTabProps) {
  const client = useQueryClient()
  const { message } = App.useApp()
  const [action, setAction] = useState<Action | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [bootstrapOpen, setBootstrapOpen] = useState(false)
  const [bootstrapping, setBootstrapping] = useState(false)
  const [bootstrapProgress, setBootstrapProgress] = useState<string | null>(null)
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)

  const data = query.data
  const now = Date.now()
  const state = evaluateCommercialState(data, now)
  const { latestBundle, activeBundle, activeServiceCodes, usable, bookingOpen, unsyncedCodes, pendingSync, canSyncNow } = state
  const active = data?.activation ?? null
  const opBundle = (activeBundle && isEffective(activeBundle, now) ? activeBundle : null)
    ?? (latestBundle && isEffective(latestBundle, now) ? latestBundle : null)

  const rows = serviceCodes.map(code => {
    const service = data?.services.find(item => item.code === code)
    const revisions = data?.revisions.filter(item => item.surveyServiceId === service?.id) ?? []
    return { code, service, revisions }
  })

  const bootstrapPreview = servicePricing && operationalWindows
    ? computeQuickBootstrapPreview(servicePricing, operationalWindows)
    : null

  let error = workflowError(query.error)
  if (query.error instanceof ApiError && [404, 405].includes(query.error.status)) {
    error = 'Máy chủ chưa cung cấp API đọc chính sách thương mại V3. Hãy triển khai bản BE có các API quản trị V3 rồi tải lại.'
  }

  async function handleSyncNow() {
    if (!data || syncing) return
    setSyncing(true)
    try {
      await syncServiceContentBundle(token, data, Date.now())
      await client.invalidateQueries({ queryKey: commercialPoliciesKey })
      void message.success('Đã ban hành và kích hoạt gói chính sách mới. Nội dung dịch vụ đã đồng bộ sang trang đăng ký.')
    } catch (err) {
      await client.invalidateQueries({ queryKey: commercialPoliciesKey })
      void message.error(workflowError(err))
    } finally {
      setSyncing(false)
    }
  }

  async function handleQuickBootstrap() {
    if (!bootstrapPreview || bootstrapping) return
    setBootstrapping(true)
    setBootstrapError(null)
    setBootstrapProgress('Đang kiểm tra dữ liệu hiện có...')
    try {
      await quickBootstrapCommercialPolicies(token, bootstrapPreview, setBootstrapProgress)
      await client.refetchQueries({ queryKey: commercialPoliciesKey })
      setBootstrapOpen(false)
      void message.success('Đã khởi tạo dịch vụ MAP/COMBO và mở đăng ký khảo sát thành công!')
    } catch (err) {
      await client.refetchQueries({ queryKey: commercialPoliciesKey })
      const msg = workflowError(err)
      setBootstrapError(msg)
      void message.error(msg)
    } finally {
      setBootstrapping(false)
      setBootstrapProgress(null)
    }
  }

  if (query.isError) {
    return <CommonState type="error" description={error} retry={() => { void query.refetch() }} />
  }

  const gates = [
    { key: 'intake', label: 'Tiếp nhận', hint: 'Cho phép khách gửi yêu cầu khảo sát', enabled: Boolean(active?.publicIntakeEnabled) },
    { key: 'capture', label: 'Thu thập', hint: 'Nhận dữ liệu bay & tải ảnh khảo sát', enabled: Boolean(active?.captureEnabled) },
    { key: 'release', label: 'Phát hành', hint: 'Công bố kết quả cho chủ vườn', enabled: Boolean(active?.releaseEnabled) },
  ]

  return <div className="services-ops-stack">
    {data && !usable ? <Alert
      className="workflow-notice"
      type="warning"
      showIcon
      title={active ? 'Gói đang áp dụng thiếu cấu hình còn hiệu lực' : 'Hệ thống chưa có gói chính sách kích hoạt'}
      description="Khách hàng tạm thời chưa thể gửi yêu cầu khảo sát. Bấm Khởi tạo nhanh gói hệ thống để tự động thiết lập theo số liệu ở tab Bảng giá & phí di chuyển."
      action={<Button
        type="primary"
        icon={<ThunderboltOutlined />}
        disabled={!bootstrapPreview}
        loading={bootstrapping}
        onClick={() => { setBootstrapError(null); setBootstrapOpen(true) }}
      >
        Khởi tạo nhanh gói hệ thống
      </Button>}
    /> : null}

    {data && pendingSync ? <Alert
      className="workflow-notice"
      type="warning"
      showIcon
      title="Nội dung dịch vụ mới chưa áp dụng ra trang đăng ký"
      description="Bạn vừa lưu bản nội dung mới cho dịch vụ. Bấm nút bên phải để ban hành và kích hoạt gói mới — tên và mô tả mới sẽ đồng bộ sang trang Đăng ký khảo sát."
      action={<Button
        type="primary"
        loading={syncing}
        disabled={!canSyncNow}
        onClick={() => { void handleSyncNow() }}
      >
        Áp dụng ngay (Ban hành & kích hoạt gói v{(latestBundle?.versionNumber ?? 0) + 1})
      </Button>}
    /> : null}

    <section className="resource-panel">
      <div className="resource-panel-heading">
        <div>
          <strong>
            Trạng thái vận hành hệ thống{' '}
            <Tag color={bookingOpen ? 'success' : 'warning'}>
              {bookingOpen ? 'Đăng ký công khai đang mở' : 'Đăng ký công khai đang đóng'}
            </Tag>
          </strong>
          <span>
            {activeBundle
              ? `Gói đang áp dụng: v${activeBundle.versionNumber}${activeServiceCodes.length ? ` · ${activeServiceCodes.join(', ')}` : ''}${latestBundle ? ` · Phiên bản mới nhất: v${latestBundle.versionNumber}` : ''}`
              : 'Chưa có gói chính sách nào được kích hoạt. Dùng Khởi tạo nhanh gói hệ thống ở khung cảnh báo phía trên.'}
          </span>
        </div>
        <Button
          type="primary"
          disabled={!opBundle}
          onClick={() => { if (opBundle) setAction(activationAction(token, opBundle, active)) }}
        >
          Cập nhật trạng thái hoạt động
        </Button>
      </div>

      <div className="services-gates-grid">
        {gates.map(gate => (
          <div key={gate.key} className="services-gate-card">
            <div>
              <strong>{gate.label}</strong>
              <span>{gate.hint}</span>
            </div>
            <Tag color={gate.enabled ? 'success' : 'default'}>{onOff(gate.enabled)}</Tag>
          </div>
        ))}
      </div>
    </section>

    <section className="resource-panel">
      <div className="resource-panel-heading">
        <div>
          <strong>Danh mục dịch vụ MAP & COMBO</strong>
          <span>
            Chỉ quản lý tên, mô tả hiển thị cho khách hàng và trạng thái hoạt động. Đơn giá thực tế chỉnh tại tab{' '}
            <Button type="link" size="small" className="pricing-inline-link" onClick={onGoToPricing}>
              Bảng giá & phí di chuyển
            </Button>.
          </span>
        </div>
      </div>

      <Table
        rowKey="code"
        loading={query.isPending}
        dataSource={data ? rows : []}
        pagination={false}
        scroll={{ x: 720 }}
        columns={[
          {
            title: 'Dịch vụ',
            render: (_, { code, service, revisions }) => {
              const unsynced = unsyncedCodes.includes(code)
              return <>
                <strong>{revisions[0]?.name ?? service?.name ?? serviceNames[code]}</strong>
                <div className="services-meta-row">
                  <Tag>{code}</Tag>
                  <span>{revisions[0] ? `Nội dung v${revisions[0].versionNumber}` : 'Chưa ban hành nội dung'}</span>
                  {unsynced ? <Tag color="warning">Mới lưu · chờ kích hoạt gói</Tag> : null}
                </div>
              </>
            },
          },
          {
            title: 'Mô tả hiển thị cho khách',
            render: (_, { service, revisions }) => {
              const desc = revisions[0]?.description ?? service?.description
              return desc
                ? <span className="services-description">{desc}</span>
                : <span className="pricing-muted">Chưa có mô tả</span>
            },
          },
          {
            title: 'Trạng thái',
            width: 150,
            render: (_, { service }) => service
              ? <Tag color={service.status === 'ACTIVE' ? 'success' : 'default'}>{serviceLabels[service.status]}</Tag>
              : <Tag>Chưa tạo</Tag>,
          },
          {
            title: 'Thao tác',
            align: 'right',
            width: 190,
            render: (_, { code, service, revisions }) => !service
              ? <Button type="primary" onClick={() => setAction(createServiceAction(token, code))}>Tạo dịch vụ {code}</Button>
              : service.status === 'ACTIVE'
                ? <Button onClick={() => setAction(revisionAction(token, service, revisions[0]))}>Sửa tên & mô tả</Button>
                : null,
          },
        ]}
      />
    </section>

    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}

    <Modal
      open={bootstrapOpen}
      title="Khởi tạo nhanh gói hệ thống"
      okText="Xác nhận & khởi tạo ngay"
      cancelText="Hủy"
      confirmLoading={bootstrapping}
      okButtonProps={{ disabled: !bootstrapPreview || bootstrapping }}
      cancelButtonProps={{ disabled: bootstrapping }}
      closable={!bootstrapping}
      maskClosable={!bootstrapping}
      keyboard={!bootstrapping}
      onOk={() => { void handleQuickBootstrap() }}
      onCancel={() => { if (!bootstrapping) setBootstrapOpen(false) }}
    >
      <p>
        Hệ thống sẽ tự động tạo dịch vụ MAP/COMBO, ban hành 3 chính sách dùng chung, đóng gói bundle và mở đăng ký công khai bằng thông số lấy từ tab <strong>Bảng giá & phí di chuyển</strong>. Các bước đã có sẵn trong DB sẽ tự động bỏ qua.
      </p>
      {bootstrapPreview ? <dl className="pricing-lines">
        <div>
          <dt>Đơn giá khởi tạo MAP</dt>
          <dd><strong>{formatVnd(bootstrapPreview.mapPricePerPole)}/trụ</strong></dd>
        </div>
        <div>
          <dt>Đơn giá khởi tạo COMBO</dt>
          <dd><strong>{formatVnd(bootstrapPreview.comboPricePerPole)}/trụ</strong><small>({formatVnd(bootstrapPreview.mapPricePerPole)} + {formatVnd(bootstrapPreview.mapPricePerPole)})</small></dd>
        </div>
        <div>
          <dt>Tiền cọc áp dụng</dt>
          <dd>
            <strong>{bootstrapPreview.depositRatePercent.toLocaleString('vi-VN')}% phí sàn + phí di chuyển</strong>
            <small>MAP từ {formatVnd(bootstrapPreview.mapFloorDeposit)} · COMBO từ {formatVnd(bootstrapPreview.comboFloorDeposit)}</small>
          </dd>
        </div>
        <div>
          <dt>Chính sách khiếu nại (bundle)</dt>
          <dd><strong>{bootstrapPreview.claimWindowDays} ngày</strong><small>Asia/Ho_Chi_Minh</small></dd>
        </div>
        <div>
          <dt>Chính sách hủy đơn (bundle)</dt>
          <dd><strong>Đổi lịch miễn phí 1 lần</strong><small>Mốc hủy {bootstrapPreview.cancellationCutoffHours} giờ</small></dd>
        </div>
      </dl> : null}
      {bootstrapProgress ? <Alert className="workflow-notice" type="info" showIcon title={bootstrapProgress} /> : null}
      {bootstrapError ? <Alert className="workflow-notice" type="error" showIcon title="Khởi tạo chưa hoàn tất" description={`${bootstrapError} Bạn có thể bấm xác nhận lại để chạy tiếp các bước còn thiếu.`} /> : null}
    </Modal>
  </div>
}
