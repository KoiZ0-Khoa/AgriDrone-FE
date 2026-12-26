import { readableCode } from '../../components/RecordReference'
import { ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, Pagination, Select, Space, Table, Tag } from 'antd'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CommonState } from '../../components/CommonState'
import { ActionModal } from '../../management/ActionModal'
import type { Action } from '../../management/actions'
import { useAuth } from '../auth/AuthContext'
import { readAuthUserId } from '../auth/authStorage'
import { orderStatusLabels } from './orderWorkflow'
import { orderPricingLines, orderPricingText } from './orderPricing'
import { OrderPaymentSummary } from './OrderPaymentSummary'
import { requestKindLabels } from './flightLabels'
import * as api from './systemOrderApi'
import { canCancelSystemOrder, systemOrderCancellationAction } from './systemOrderActions'
import type { SystemOrder } from './systemOrderTypes'
import { assignmentColor, assignmentStatusLabel } from './managerDeadlineWorkflow'
import { orderCreatedPeriod, orderPeriodOptions, orderPeriodValue, orderYearOptions, setOrderPeriod } from './orderPeriodFilter'
import { dateTime, workflowError } from './workflow'

const filterKeys = ['status', 'tenantId', 'farmId', 'orderId', 'serviceCode'] as const
type FilterKey = typeof filterKeys[number]

export function SystemOrdersPage() {
  const token = useAuth().session!.accessToken
  const requesterId = readAuthUserId(token)
  const [action, setAction] = useState<Action | null>(null)
  const [page, setPage] = useState(1)
  const [params, setParams] = useSearchParams()
  const created = orderCreatedPeriod(params)
  const filters = { ...Object.fromEntries(filterKeys.map(key => [key, params.get(key) ?? ''])) as Record<FilterKey, string>, ...created }
  const query = useQuery({ queryKey: ['system-survey-orders', page, filters], queryFn: ({ signal }) => api.getSystemOrders(token, page, filters, signal) })
  function filter(key: FilterKey, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setPage(1); setParams(next)
  }
  const filterPeriod = (year: string, period: string) => { setPage(1); setParams(setOrderPeriod(params, year, period)) }
  return <>
    <section className="resource-page-heading"><div><span className="page-kicker">Quản lý khảo sát</span><h1>Đơn khảo sát</h1><p>Theo dõi tiến độ, đơn giá đã chốt và thanh toán của các đơn khảo sát V3.</p></div><Space wrap><Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { void query.refetch() }}>Tải lại</Button></Space></section>
    <section className="resource-panel">
      <div className="workflow-toolbar">
        <Select aria-label="Trạng thái đơn khảo sát" value={filters.status} onChange={value => filter('status', value)} options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(orderStatusLabels).map(([value, label]) => ({ value, label }))]} />
        <Select aria-label="Gói dịch vụ" value={filters.serviceCode} onChange={value => filter('serviceCode', value)} options={[{ value: '', label: 'Tất cả gói' }, { value: 'MAP', label: 'Bản đồ & đếm trụ' }, { value: 'COMBO', label: 'Bản đồ & sàng lọc bệnh' }]} />
        <Select aria-label="Năm tạo đơn" value={created.year ?? ''} onChange={value => filterPeriod(value, orderPeriodValue(created))} options={orderYearOptions(created.year)} />
        {/* Luôn hiện để người dùng biết có lọc theo tháng/quý; chưa chọn năm thì khóa lại. */}
        <Select aria-label="Tháng hoặc quý tạo đơn" disabled={!created.year} placeholder="Chọn năm trước" popupMatchSelectWidth={false}
          value={created.year ? orderPeriodValue(created) : undefined} onChange={value => filterPeriod(created.year!, value)} options={orderPeriodOptions} />
        {filters.orderId ? <Tag closable color="blue" onClose={() => filter('orderId', '')}>Đơn đã chọn</Tag> : null}
        {filters.tenantId ? <Tag closable onClose={() => filter('tenantId', '')}>Cùng đơn vị đã chọn</Tag> : null}
        {filters.farmId ? <Tag closable onClose={() => filter('farmId', '')}>Nông trại đã chọn</Tag> : null}
      </div>
      {query.isError ? <CommonState type="error" description={workflowError(query.error)} retry={() => query.refetch()} /> : <>
        <Table<SystemOrder> className="system-orders-table" rowKey="surveyOrderId" dataSource={query.data?.items ?? []} loading={query.isPending} pagination={false} scroll={{ x: 1250 }}
          locale={{ emptyText: filters.orderId ? 'Không tìm thấy đơn đã chọn trong danh sách đơn V3.' : 'Chưa có đơn khảo sát phù hợp với bộ lọc.' }} columns={[
          { title: 'Nông trại', width: 230, render: (_, order) => <><strong><Link to={'/system/survey-orders/' + encodeURIComponent(order.surveyOrderId)}>{order.farmName}</Link></strong><div className="form-hint">{[order.tenantName, readableCode(order.farmCode)].filter(Boolean).join(' · ')}</div>{readableCode(order.orderNumber) ? <div className="form-hint">{readableCode(order.orderNumber)}</div> : null}</> },
          { title: 'Gói & đơn giá chốt', width: 260, render: (_, order) => {
            const lines = orderPricingLines(order)
            return <>
              <div><Tag>{order.serviceCode === 'COMBO' ? 'Bản đồ & sàng lọc bệnh' : order.serviceCode === 'MAP' ? 'Bản đồ & đếm trụ' : order.serviceCode}</Tag>{order.serviceName}</div>
              {order.requestKind ? <div className="form-hint">{requestKindLabels[order.requestKind] ?? order.requestKind}</div> : null}
              {lines.length ? lines.map(item => <div key={item.label} className="form-hint">{lines.length > 1 ? `${item.label}: ` : ''}{orderPricingText(item, order.currency)}</div>) : <div className="form-hint">Chưa có đơn giá chốt</div>}
            </>
          } },
          { title: 'Số lần bay', width: 110, render: (_, order) => <>{order.flightCount} lượt{order.flightCount ? <div className="form-hint">{order.completedFlightCount} đạt</div> : null}</> },
          { title: 'Đã thanh toán / Còn lại', width: 190, render: (_, order) => <OrderPaymentSummary order={order} /> },
          { title: 'Trạng thái', width: 200, render: (_, order) => <Space orientation="vertical" size={4}>
            <Tag>{orderStatusLabels[order.status] ?? order.status}</Tag>
            {order.assignmentStatus ? <Tag color={assignmentColor(order.assignmentStatus)}>{assignmentStatusLabel(order.assignmentStatus)}</Tag> : null}
            {order.currentFlightDeadlineAt ? <div className="form-hint">Hạn: {dateTime(order.currentFlightDeadlineAt)}</div> : null}
            {order.isDeadlineOverdue && order.assignmentStatus !== 'CHECKED_OUT' ? <Tag color="red">Quá hạn bay</Tag> : null}
          </Space> },
          { title: 'Cập nhật', width: 150, render: (_, order) => dateTime(order.updatedAt) },
          { title: 'Thao tác', render: (_, order) => <Space wrap>
            <Link className="workflow-detail-link" to={'/system/survey-orders/' + encodeURIComponent(order.surveyOrderId)}>Chi tiết →</Link>
            <Button size="small" onClick={() => { const next = new URLSearchParams(params); next.set('farmId', order.farmId); next.delete('orderId'); setPage(1); setParams(next) }}>Cùng nông trại</Button>
            <Button size="small" onClick={() => { const next = new URLSearchParams(params); next.set('tenantId', order.tenantId); next.delete('farmId'); next.delete('orderId'); setPage(1); setParams(next) }}>Cùng đơn vị</Button>
            {requesterId && canCancelSystemOrder(order) ? <Button size="small" danger onClick={() => setAction(systemOrderCancellationAction(token, requesterId, order))}>Hủy đơn</Button> : null}
          </Space> },
        ]} />
        <Pagination current={page} pageSize={20} total={query.data?.totalCount ?? 0} onChange={setPage} showSizeChanger={false} />
      </>}
    </section>
    {action ? <ActionModal action={action} close={() => setAction(null)} /> : null}
  </>
}
