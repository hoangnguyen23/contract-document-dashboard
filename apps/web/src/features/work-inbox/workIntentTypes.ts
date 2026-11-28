export const workIntentLabels = {
  'expiring-contracts': 'hợp đồng sắp hết hiệu lực trong 30 ngày',
  'overdue-reviews': 'vòng xét duyệt hồ sơ đã quá thời hạn xử lý',
  'overdue-obligations': 'nghĩa vụ hợp đồng chưa hoàn thành đã quá hạn',
  'failed-notices': 'thông báo đã gửi nhưng bị lỗi chuyển phát',
  'readiness-review': 'hợp đồng cần rà soát lại điều kiện sẵn sàng có hiệu lực',
  unsupported: 'nội dung khác ngoài năm nhóm công việc đã nêu',
} as const;

export type WorkIntent = Exclude<keyof typeof workIntentLabels, 'unsupported'>;
export type IntentRequest = { id: number; question: string };
export type IntentReply = { id: number; kind: 'suggestion'; intent: WorkIntent } | { id: number; kind: 'unsupported' | 'error' };
