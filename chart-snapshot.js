function downloadPng(canvas, fileName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) { reject(Error('Could not save the chart image.')); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      resolve();
    }, 'image/png');
  });
}

export async function saveChartSnapshot(host, localChart, symbol, interval) {
  const name = symbol + '-' + interval + '.png';
  if (localChart) return downloadPng(localChart.snapshot(),name);
  const devices = navigator.mediaDevices;
  if (!devices?.setCaptureHandleConfig || !window.CropTarget || !devices.getDisplayMedia ||
      !window.BrowserCaptureMediaStreamTrack?.prototype.cropTo) {
    window.print();
    return;
  }
  const handle = crypto.randomUUID();
  devices.setCaptureHandleConfig({handle,permittedOrigins:[location.origin]});
  let stream;
  const video = document.createElement('video');
  try {
    stream = await devices.getDisplayMedia({audio:false,video:{displaySurface:'browser'},preferCurrentTab:true});
    const track = stream.getVideoTracks()[0];
    if (track.getCaptureHandle()?.handle !== handle) throw Error('Select this TradingPRO tab to save the chart.');
    await track.cropTo(await CropTarget.fromElement(host));
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    if (!canvas.width || !canvas.height) throw Error('The chart image is not ready.');
    canvas.getContext('2d').drawImage(video,0,0);
    await downloadPng(canvas,name);
  } finally {
    for (const track of stream?.getTracks() || []) track.stop();
    video.srcObject = null;
    devices.setCaptureHandleConfig({handle:'',permittedOrigins:[]});
  }
}
