// WebRTC qua WHEP: đúng 1 request HTTP để đổi SDP, sau đó media chạy riêng qua UDP.

export async function playWebRTC(video, streamName) {
  const pc = new RTCPeerConnection();

  // Chỉ nhận video, không gửi gì lên.
  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.ontrack = (e) => { video.srcObject = new MediaStream([e.track]); };

  // 1. Tạo offer: "tôi nhận được những codec này, qua những địa chỉ mạng này".
  await pc.setLocalDescription(await pc.createOffer());
  // Chờ gom đủ ICE candidate rồi mới gửi, để khỏi phải làm trickle ICE.
  await iceGatheringDone(pc);

  // 2. Gửi offer, nhận answer.
  const res = await fetch(`/api/webrtc?src=${encodeURIComponent(streamName)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: pc.localDescription.sdp,
  });
  if (!res.ok) {
    pc.close();
    throw new Error(`WHEP ${res.status}: ${await res.text()}`);
  }

  // 3. Áp answer. Từ đây trình duyệt tự kết nối, giải mã và phát.
  await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });

  // Đổi SDP xong chưa có nghĩa là media thông: phải chờ ICE + DTLS nối được.
  try {
    await connected(pc);
  } catch (err) {
    pc.close();
    video.srcObject = null;
    throw err;
  }

  return () => {
    pc.close();
    video.srcObject = null;
  };
}

function connected(pc, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ICE kẹt ở "${pc.iceConnectionState}"`)), timeoutMs);
    const check = () => {
      if (pc.connectionState === 'connected') { clearTimeout(timer); resolve(); }
      if (pc.connectionState === 'failed') { clearTimeout(timer); reject(new Error('ICE thất bại')); }
    };
    pc.addEventListener('connectionstatechange', check);
    check();
  });
}

function iceGatheringDone(pc, timeoutMs = 1000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    // Có máy gom candidate rất lâu (VPN, nhiều card mạng) nên đặt giới hạn.
    const timer = setTimeout(resolve, timeoutMs);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
    });
  });
}
