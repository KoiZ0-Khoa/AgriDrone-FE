// Theme riêng cho Alert: màu chính (xanh thương hiệu) dùng cho nút/link, nhưng không để mọi khung info/success
// thành một mảng xanh rêu đậm. Info = xám nhạt (chỉ để đọc), success = xanh rất nhạt; warning/error giữ màu mạnh.
// Quy ước dùng Alert vs StatusNote: xem src/components/StatusNote.tsx.
export const alertComponentTheme = {
  colorInfo: '#6b7a72',
  colorInfoBg: '#f4f6f5',
  colorInfoBorder: '#e1e6e3',
  colorSuccessBg: '#eef6f1',
  colorSuccessBorder: '#d3e7db',
  colorTextHeading: '#182c22',
  colorText: '#4f5c55',
  defaultPadding: '10px 14px',
  withDescriptionPadding: '12px 16px',
  withDescriptionIconSize: 18,
} as const
