import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Form, Input, Modal, Select } from 'antd'
import { ApiError } from '../api/client'
import { validate, type Action, type Values } from './actions'
import { FormSubmit } from '../components/FormSubmit'

export function ActionModal({ action, close }: { action: Action; close: () => void }) {
  const [values, setValues] = useState<Values>(() => Object.fromEntries(action.fields.map(f => [f.key, f.value ?? ''])))
  const client = useQueryClient()
  const { message } = App.useApp()
  const submitting = useRef(false)
  const mutation = useMutation({ mutationFn: async () => { validate(action.fields, values); await action.run(values) }, onSuccess: async () => {
    message.success(action.success ?? 'Đã lưu thay đổi')
    close()
    await client.invalidateQueries()
    await action.after?.()
  }, onSettled: () => { submitting.current = false } })
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409
  const versionConflict = conflict && (mutation.error instanceof ApiError && (mutation.error.code?.endsWith('VersionConflict') || mutation.error.code?.includes('ConcurrentUpdate')))
  const forbidden = mutation.error instanceof ApiError && [403, 404].includes(mutation.error.status)
  const blocked = mutation.isPending || Boolean(conflict || forbidden)
  function submit() { if (blocked || submitting.current) return; submitting.current = true; mutation.mutate() }
  return <Modal open title={action.title} okText={action.submitLabel ?? 'Xác nhận'} cancelText={conflict ? 'Đóng và tải lại' : 'Hủy'} confirmLoading={mutation.isPending}
    okButtonProps={{ danger: action.danger, disabled: blocked, autoFocus: action.fields.length === 0 }} cancelButtonProps={{ disabled: mutation.isPending }} closable={!mutation.isPending} maskClosable={!mutation.isPending} keyboard={!mutation.isPending}
    onOk={submit} onCancel={() => { if (!mutation.isPending) { if (conflict) void client.refetchQueries({ type: 'active' }); close() } }}>
    {action.description ? <p>{action.description}</p> : null}
    <Form layout="vertical" disabled={blocked} onFinish={submit}>
      <FormSubmit disabled={blocked} />
      {action.fields.map(f => <Form.Item key={f.key} label={f.label} required={!f.optional}>
        {f.kind === 'password' ? <Input.Password autoComplete="off" value={values[f.key]} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} /> : f.kind === 'multiline' ? <Input.TextArea rows={3} maxLength={f.max} placeholder={f.placeholder} value={values[f.key]} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} /> : f.kind === 'select' ? <Select className="action-field-select" value={values[f.key] || undefined} options={f.options} onChange={value => setValues(v => ({ ...v, [f.key]: value }))} /> : <Input value={values[f.key]} maxLength={f.max} placeholder={f.placeholder} type={f.kind === 'email' || f.kind === 'tel' || f.kind === 'datetime-local' ? f.kind : 'text'} inputMode={f.kind === 'number' ? 'decimal' : undefined} onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />}
      </Form.Item>)}
    </Form>
    {mutation.error ? <Alert type="error" showIcon title={versionConflict ? 'Dữ liệu đã thay đổi. Đóng form, chờ tải lại và mở chỉnh sửa để kiểm tra bản mới.' : forbidden ? 'Bạn không có quyền hoặc dữ liệu không còn trong phạm vi truy cập.' : mutation.error.message} description={mutation.error instanceof ApiError ? <><p>Mã lỗi: <code>{mutation.error.code ?? `HTTP ${mutation.error.status}`}</code></p>{mutation.error.traceId ? <p>Mã tra cứu: <code>{mutation.error.traceId}</code></p> : null}</> : undefined} /> : null}
  </Modal>
}
