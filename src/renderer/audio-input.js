export async function audioFileToWav(file) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('语音文件需小于 20 MB');
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > 120) throw new Error('语音文件最长 2 分钟，请截短后上传');
    const targetRate = 16000;
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * targetRate), targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const audio = await offline.startRendering();
    return pcmToWav(audio.getChannelData(0), targetRate);
  } catch (error) {
    if (error.name === 'EncodingError') throw new Error('无法解码此语音文件，请改用 WAV、MP3 或 M4A');
    throw error;
  } finally { await context.close(); }
}

export function pcmToWav(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const ascii = (offset, value) => {
    for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
  };
  ascii(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let index = 0; index < samples.length; index++) {
    const amplitude = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(44 + index * 2, amplitude < 0 ? amplitude * 32768 : amplitude * 32767, true);
  }
  return new Uint8Array(buffer);
}
