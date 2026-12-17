import { ReloadOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Form, Input, InputNumber, Space } from 'antd'
import { useEffect, useState } from 'react'
import { CommonState } from '../../components/CommonState'
import { useAuth } from '../auth/AuthContext'
import {
  comboPolicyChanged, comboPolicyError, comboPolicyFields, comboPolicyValues, getComboInferencePolicy, nextComboPolicyVersion, saveComboInferencePolicy,
  type ComboInferencePolicyValues,
} from './comboInferencePolicyApi'
import { dateTime, workflowError } from './workflow'
import { StatusNote } from '../../components/StatusNote'

const queryKey = ['combo-inference-policy']

// System Admin chỉnh ngưỡng AI COMBO. Manager không nhập các số này khi chạy nhận diện: BE đọc cấu hình đang hoạt động.
export function ComboInferencePolicyPage() {
  const { session } = useAuth()
  const token = session!.accessToken
  const client = useQueryClient()
  const [form] = Form.useForm<ComboInferencePolicyValues>()
  const [saved, setSaved] = useState(false)
  const query = useQuery({ queryKey, queryFn: ({ signal }) => getComboInferencePolicy(token, signal), retry: false })
  const current = query.data ? comboPolicyValues(query.data) : null
  const values = Form.useWatch([], form) as ComboInferencePolicyValues | undefined
  const changed = !!current && !!values && comboPolicyChanged(current, values)
  const sameVersion = !!current && values?.policyVersion?.trim() === current.policyVersion.trim()

  useEffect(() => { if (query.data) form.setFieldsValue(comboPolicyValues(query.data)) }, [form, query.data])
  // Đổi thông số mà vẫn để phiên bản cũ thì gợi ý sẵn phiên bản kế tiếp.
  useEffect(() => {
    if (current && changed && sameVersion) form.setFieldValue('policyVersion', nextComboPolicyVersion(current.policyVersion))
  }, [changed, sameVersion, current, form])

  const save = useMutation({
    retry: false,
    mutationFn: (next: ComboInferencePolicyValues) => saveComboInferencePolicy(token, current!, next),
    onSuccess: data => { client.setQueryData(queryKey, data); setSaved(true) },
  })

  return <section className="resource-panel workflow-section" aria-label="Cấu hình AI">
    <div className="resource-panel-heading">
      <div><strong>Cấu hình AI phát hiện bệnh (gói kết hợp)</strong><span>Áp dụng cho các lượt nhận diện bệnh mới của đơn bản đồ &amp; sàng lọc bệnh. Quản lý vận hành không cần nhập lại khi chạy AI.</span></div>
      <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => { setSaved(false); save.reset(); void query.refetch() }}>Tải lại cấu hình</Button>
    </div>
    {query.isPending ? <p>Đang tải cấu hình…</p>
      : query.isError ? <CommonState type="error" description={comboPolicyError(query.error) ?? workflowError(query.error)} retry={() => query.refetch()} />
      : <>
        <p className="form-hint">Mô hình {query.data.modelName} · {query.data.modelVersion} · cập nhật {dateTime(query.data.updatedAt)}</p>
        <Form form={form} layout="vertical" disabled={save.isPending} onValuesChange={() => setSaved(false)}
          onFinish={next => save.mutate({ ...current!, ...next })}>
          <div className="mapping-form-grid">
            {comboPolicyFields.map(field => <Form.Item key={field.key} name={field.key} label={field.label} extra={field.hint}
              rules={[{ required: true, message: 'Nhập giá trị.' }, { validator: (_, value: number | null) => {
                if (value == null) return Promise.resolve()
                const tooLow = field.exclusiveMin ? value <= field.min : value < field.min
                return tooLow || value > field.max || (field.integer && !Number.isInteger(value))
                  ? Promise.reject(new Error(`${field.integer ? 'Số nguyên ' : ''}${field.exclusiveMin ? `lớn hơn ${field.min}` : `từ ${field.min}`}, tối đa ${field.max}.`))
                  : Promise.resolve()
              } }]}>
              <InputNumber min={field.exclusiveMin ? undefined : field.min} max={field.max} step={field.step} precision={field.integer ? 0 : undefined} style={{ width: '100%' }} />
            </Form.Item>)}
          </div>
          <Form.Item name="policyVersion" label="Phiên bản cấu hình" extra="Đổi bất kỳ thông số nào thì phải dùng phiên bản mới; hệ thống gợi ý sẵn phiên bản kế tiếp."
            rules={[{ required: true, whitespace: true, message: 'Nhập phiên bản cấu hình.' }, { max: 128 },
              { validator: (_, value: string) => changed && value?.trim() === current?.policyVersion.trim()
                ? Promise.reject(new Error('Đã đổi thông số nên phải dùng phiên bản mới.')) : Promise.resolve() }]}>
            <Input maxLength={128} style={{ maxWidth: 320 }} />
          </Form.Item>
          <Space wrap>
            <Button type="primary" htmlType="submit" loading={save.isPending} disabled={!changed}>Lưu cấu hình</Button>
            <Button disabled={!changed || save.isPending} onClick={() => { if (current) form.setFieldsValue(current) }}>Hoàn tác thay đổi</Button>
          </Space>
        </Form>
        {save.isError ? <Alert className="workflow-notice" type="error" showIcon title={comboPolicyError(save.error) ?? workflowError(save.error)} /> : null}
        {saved && !save.isError ? <StatusNote tone="success" title={`Đã lưu cấu hình phiên bản ${query.data.policyVersion}.`} /> : null}
      </>}
  </section>
}
