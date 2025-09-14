document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const landingView = document.getElementById('landingView');
    const editorView = document.getElementById('editorView');
    const progressView = document.getElementById('progressView');

    const videoUrlInput = document.getElementById('videoUrlInput');
    const videoFileInput = document.getElementById('videoFileInput');
    const termsCheckbox = document.getElementById('termsCheckbox');
    const getStartedBtn = document.getElementById('getStartedBtn');

    const videoPlayer = document.getElementById('videoPlayer');
    const videoContainer = document.getElementById('videoContainer');
    const timelineContainer = document.getElementById('timelineContainer');
    const startTimeInput = document.getElementById('startTime');
    const endTimeInput = document.getElementById('endTime');
    
    const aspectButtons = document.querySelectorAll('.aspect-btn');
    const suggestedClipsContainer = document.getElementById('suggestedClipsContainer');

    const subtitleText = document.getElementById('subtitleText');
    const watermarkText = document.getElementById('watermarkText');
    const exportBtn = document.getElementById('exportBtn');

    const progressBar = document.getElementById('progressBar');
    const logArea = document.getElementById('log');
    const downloadArea = document.getElementById('downloadArea');
    const downloadLink = document.getElementById('downloadLink');

    // --- State ---
    let ffmpeg;
    let videoFile;
    let videoDuration = 0;

    // --- FFmpeg Initialization ---
    const { createFFmpeg, fetchFile } = FFmpeg;
    ffmpeg = createFFmpeg({
        log: true,
        corePath: 'https://unpkg.com/@ffmpeg/core@0.10.0/dist/ffmpeg-core.js', // Older core for better compatibility
    });

    const initializeFFmpeg = async () => {
        if (!ffmpeg.isLoaded()) {
            console.log('Loading ffmpeg-core.js');
            await ffmpeg.load();
            console.log('FFmpeg loaded.');
        }
    };

    // --- UI Logic ---
    const switchView = (view) => {
        landingView.classList.add('hidden');
        editorView.classList.add('hidden');
        progressView.classList.add('hidden');
        view.classList.remove('hidden');
    };

    videoUrlInput.addEventListener('input', () => {
        alert('Pasting video links is disabled due to browser security (CORS). Please use the file upload option.');
        videoUrlInput.value = '';
    });

    const checkCanStart = () => {
        getStartedBtn.disabled = !(videoFile && termsCheckbox.checked);
    };

    termsCheckbox.addEventListener('change', checkCanStart);
    videoFileInput.addEventListener('change', (e) => {
        videoFile = e.target.files[0];
        if (videoFile) {
            checkCanStart();
        }
    });

    getStartedBtn.addEventListener('click', async () => {
        if (!videoFile) return;
        const videoURL = URL.createObjectURL(videoFile);
        videoPlayer.src = videoURL;
        switchView(editorView);
        await initializeFFmpeg();
    });

    videoPlayer.addEventListener('loadedmetadata', () => {
        videoDuration = videoPlayer.duration;
        endTimeInput.value = Math.min(15, videoDuration).toFixed(1);
        endTimeInput.max = videoDuration;
        startTimeInput.max = videoDuration;
        generateThumbnails();
        analyzeAudio();
    });

    // --- Editor Functionality ---
    const generateThumbnails = async () => {
        timelineContainer.innerHTML = 'Generating thumbnails...';
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        const interval = videoDuration / 10;
        let thumbnailsHTML = '';

        for (let i = 0; i < videoDuration; i += interval) {
            videoPlayer.currentTime = i;
            // Wait for the seek to complete
            await new Promise(resolve => videoPlayer.addEventListener('seeked', resolve, { once: true }));
            
            canvas.width = videoPlayer.videoWidth;
            canvas.height = videoPlayer.videoHeight;
            ctx.drawImage(videoPlayer, 0, 0, canvas.width, canvas.height);
            
            const dataUrl = canvas.toDataURL('image/jpeg');
            thumbnailsHTML += `<img src="${dataUrl}" class="thumbnail" alt="thumbnail at ${i.toFixed(1)}s">`;
        }
        timelineContainer.innerHTML = thumbnailsHTML;
        videoPlayer.currentTime = 0;
    };

    const analyzeAudio = async () => {
        try {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const response = await fetch(videoPlayer.src);
            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
            const channelData = audioBuffer.getChannelData(0); // Use the first channel
            const sampleRate = audioBuffer.sampleRate;
            const threshold = 0.3; // Volume threshold for a "peak"
            const clipLength = 10; // Desired clip length in seconds
            const peaks = [];

            // Find peaks
            for (let i = 0; i < channelData.length; i++) {
                if (Math.abs(channelData[i]) > threshold) {
                    const time = i / sampleRate;
                    // Avoid adding peaks that are too close to each other
                    if (peaks.length === 0 || time > peaks[peaks.length - 1].time + clipLength) {
                        peaks.push({ time, value: Math.abs(channelData[i]) });
                    }
                }
            }

            // Sort by loudness and take top 3
            peaks.sort((a, b) => b.value - a.value);
            const topPeaks = peaks.slice(0, 3);
            
            suggestedClipsContainer.innerHTML = '';
            if (topPeaks.length === 0) {
                 suggestedClipsContainer.innerHTML = '<p>No significant audio peaks found.</p>';
                 return;
            }

            topPeaks.forEach(peak => {
                const start = Math.max(0, peak.time - 2);
                const end = Math.min(videoDuration, start + clipLength);
                const btn = document.createElement('button');
                btn.textContent = `Clip @ ${start.toFixed(1)}s`;
                btn.onclick = () => {
                    startTimeInput.value = start.toFixed(1);
                    endTimeInput.value = end.toFixed(1);
                    videoPlayer.currentTime = start;
                };
                suggestedClipsContainer.appendChild(btn);
            });
        } catch(e) {
            console.error('Audio analysis failed:', e);
            suggestedClipsContainer.innerHTML = '<p>Could not analyze audio for this file.</p>';
        }
    };
    
    aspectButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            aspectButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const aspect = btn.dataset.aspect;
            videoContainer.className = `aspect-${aspect}`;
        });
    });

    // --- Export Logic ---
    exportBtn.addEventListener('click', async () => {
        switchView(progressView);
        downloadArea.classList.add('hidden');
        logArea.textContent = 'Starting export process... \n';

        const startTime = parseFloat(startTimeInput.value);
        const endTime = parseFloat(endTimeInput.value);
        const duration = endTime - startTime;
        const aspect = document.querySelector('.aspect-btn.active').dataset.aspect;
        const subs = subtitleText.value.trim();
        const watermark = watermarkText.value.trim();
        
        const command = [];
        command.push('-i', videoFile.name); // Input file
        command.push('-ss', startTime.toString()); // Start time
        command.push('-t', duration.toString()); // Duration
        
        // Video Filters
        let vf = [];
        if (aspect !== 'original') {
            const ratio = aspect === '9:16' ? '9/16' : '1/1';
            // Crop to center: crop=w:h:x:y
            vf.push(`crop=ih*${ratio}:ih,scale=720:-2`);
        }
        if (subs) {
            const srtContent = subs.split('\n').map((line, i) => `${i+1}\n00:00:0${i},000 --> 00:00:0${i+1},000\n${line}`).join('\n\n');
            await ffmpeg.FS('writeFile', 'subs.srt', srtContent);
            // Escape special characters for FFmpeg filter
            const fontPath = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'; // A path inside the wasm environment
            vf.push(`subtitles=subs.srt:force_style='FontName=DejaVu Sans,FontSize=24,PrimaryColour=&H00FFFFFF,BorderStyle=3,Outline=1,Shadow=1'`);
        }
        if (watermark) {
            vf.push(`drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='${watermark.replace(/:/g, '\\:')}':x=10:y=10:fontsize=20:fontcolor=white:shadowcolor=black:shadowx=1:shadowy=1`);
        }

        if (vf.length > 0) {
            command.push('-vf', vf.join(','));
        }

        command.push('-c:a', 'copy'); // Copy audio to speed up
        command.push('output.mp4'); // Output file

        try {
            logArea.textContent += `Writing input file to memory...\n`;
            ffmpeg.FS('writeFile', videoFile.name, await fetchFile(videoFile));

            logArea.textContent += `Running FFmpeg command: ffmpeg ${command.join(' ')}\n\n`;

            ffmpeg.setProgress(({ ratio }) => {
                progressBar.value = ratio * 100;
            });

            await ffmpeg.run(...command);

            logArea.textContent += `\nExport complete! Reading output file...\n`;
            const data = ffmpeg.FS('readFile', 'output.mp4');
            const videoBlob = new Blob([data.buffer], { type: 'video/mp4' });
            const url = URL.createObjectURL(videoBlob);
            
            downloadLink.href = url;
            downloadArea.classList.remove('hidden');

        } catch (error) {
            logArea.textContent += `\n\n--- ERROR ---\n${error}`;
            console.error(error);
        }
    });
});