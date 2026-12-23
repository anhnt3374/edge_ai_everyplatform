// Ô nhập -> tên stream trong go2rtc. Để trống thì dùng "cam" khai báo sẵn trong go2rtc.yaml.
// Với link RTSP: đăng ký tạm vào go2rtc (PATCH chỉ giữ trong RAM, không ghi link/mật khẩu
// ra file cấu hình). Phải đăng ký trước vì HLS chỉ phát stream go2rtc đã biết.
export async function openSource(text) {
  const url = text.trim();
  if (!url) return 'cam';
  if (!/^rtsps?:\/\//.test(url)) throw new Error('Link phải bắt đầu bằng rtsp:// hoặc rtsps://');

  const res = await fetch(`/api/streams?${new URLSearchParams({ name: url, src: url })}`, { method: 'PATCH' });
  if (!res.ok) throw new Error(`go2rtc không nhận link: ${await res.text()}`);
  return url;
}
