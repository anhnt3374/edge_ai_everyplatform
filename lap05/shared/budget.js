// Quản lý ngân sách cho Stage 2: mỗi frame chỉ xử lý tối đa K vật thể, việc quan trọng làm trước.
//
// Vì sao cần: Stage 1 (tìm mặt, tìm xe) tốn thời gian như nhau dù cảnh có 1 hay 50 người.
// Stage 2 (nhận dạng, đọc biển) thì chạy MỘT LẦN CHO MỖI vật thể, nên cảnh đông là nghẽn.

/**
 * jobs: [{ track, urgent, value }]. urgent = chưa có kết quả nào, value = lợi ích ước tính.
 * Trả về các việc được làm trong frame này, phần còn lại chờ frame sau.
 */
export function pickJobs(jobs, limit) {
  return jobs.sort((a, b) => (b.urgent - a.urgent) || (b.value - a.value)).slice(0, limit);
}
