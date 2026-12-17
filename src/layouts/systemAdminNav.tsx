import {
  BankOutlined,
  CalculatorOutlined,
  CheckSquareOutlined,
  DashboardOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  FundOutlined,
  InboxOutlined,
  RocketOutlined,
  SolutionOutlined,
  TagsOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import type { ExtraTitle, NavGroup, NavTab } from './navigation'

export const managerOpsTabs: NavTab[] = [
  { to: '/system/managers', label: 'Hồ sơ quản lý', title: 'Quản lý vận hành' },
  { to: '/system/managers/schedule', label: 'Điều phối lịch', title: 'Bảng điều phối lịch quản lý vận hành' },
  { to: '/system/managers/deadline-policies', label: 'Chính sách hạn bay', title: 'Chính sách hạn hoàn thành lịch bay' },
  { to: '/system/managers/field-checkin-policies', label: 'Xác minh hiện trường', title: 'Chính sách xác minh hiện trường' },
]

export const surveyOrderTabs: NavTab[] = [
  { to: '/system/survey-orders', label: 'Danh sách đơn', title: 'Đơn khảo sát' },
  { to: '/system/survey-orders/quality-refunds', label: 'Báo sai & hoàn tiền', title: 'Hoàn tiền khảo sát' },
]

export const plantAiBase = '/system/plant-ai'
export const plantAiTabs: NavTab[] = [
  { to: `${plantAiBase}/conditions`, label: 'Tình trạng cây', title: 'Danh mục tình trạng cây' },
  { to: `${plantAiBase}/labels`, label: 'Nhãn & hướng dẫn', title: 'Nhãn và hướng dẫn sức khỏe cây trồng' },
  { to: `${plantAiBase}/ai-config`, label: 'Cấu hình AI', title: 'Cấu hình AI' },
]

export const systemAdminNavigation: NavGroup[] = [
  { items: [
    { to: '/system', end: true, label: 'Tổng quan hệ thống', icon: <DashboardOutlined aria-hidden="true" /> },
  ] },
  { label: 'Kinh doanh', items: [
    { to: '/system/survey-requests', label: 'Yêu cầu khảo sát', icon: <InboxOutlined aria-hidden="true" /> },
    { to: '/system/survey-orders', label: 'Đơn khảo sát', icon: <FileTextOutlined aria-hidden="true" />, tabs: surveyOrderTabs },
    { to: '/system/revenue', label: 'Doanh thu', title: 'Báo cáo doanh thu', icon: <FundOutlined aria-hidden="true" /> },
    { to: '/system/pricing-config', label: 'Bảng giá & phí di chuyển', icon: <CalculatorOutlined aria-hidden="true" /> },
    { to: '/system/survey-services', label: 'Dịch vụ & đơn giá', icon: <TagsOutlined aria-hidden="true" /> },
  ] },
  { label: 'Vận hành', items: [
    { to: '/system/managers', label: 'Quản lý vận hành', icon: <SolutionOutlined aria-hidden="true" />, tabs: managerOpsTabs },
    { to: '/system/drones', label: 'Drone', title: 'Drone hệ thống', icon: <RocketOutlined aria-hidden="true" /> },
    { to: '/system/preflight-checklist', label: 'Kiểm tra trước bay', icon: <CheckSquareOutlined aria-hidden="true" /> },
  ] },
  { label: 'AI cây trồng', items: [
    { to: plantAiBase, label: 'Chẩn đoán cây trồng', icon: <ExperimentOutlined aria-hidden="true" />, tabs: plantAiTabs },
  ] },
  { label: 'Tổ chức', items: [
    { to: '/system/tenants', label: 'Đơn vị', title: 'Quản lý đơn vị', icon: <BankOutlined aria-hidden="true" /> },
    { to: '/system/users', label: 'Người dùng', title: 'Quản lý người dùng', icon: <TeamOutlined aria-hidden="true" /> },
  ] },
]

export const systemAdminExtraTitles: ExtraTitle[] = [
  { to: '/system/account', title: 'Tài khoản quản trị' },
]
