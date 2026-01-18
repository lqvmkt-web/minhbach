import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Rewind, Gauge, Radio, Maximize, AlertCircle, X } from 'lucide-react';

interface CameraPlayerProps {
    src?: string;
    className?: string;
    onClose?: () => void; // Optional callback if parent wants to handle close
}

export const CameraPlayer: React.FC<CameraPlayerProps> = ({ src, className, onClose }) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const hlsRef = useRef<Hls | null>(null);
    const [playbackSpeed, setPlaybackSpeed] = useState(1);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const isDragging = useRef(false);
    const lastPos = useRef({ x: 0, y: 0 });
    const [isHovered, setIsHovered] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);

    // Determine effective source (Demo mode if src is missing or 'demo')
    const effectiveSrc = (!src || src === 'demo')
        ? 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
        : src;

    const isDemo = (!src || src === 'demo');

    // Handle Fullscreen Cleanup / Listener
    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(!!document.fullscreenElement);
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    // Initialize Video / HLS
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !effectiveSrc) return;

        const isHLS = effectiveSrc.includes('.m3u8') || effectiveSrc.includes('go2rtc');

        // Reset error
        setError(null);

        if (Hls.isSupported() && isHLS) {
            if (hlsRef.current) {
                hlsRef.current.destroy();
            }
            const hls = new Hls({
                enableWorker: true,
                lowLatencyMode: true,
                backBufferLength: 90 // Keep 90s in buffer for replay
            });
            hlsRef.current = hls;
            hls.loadSource(effectiveSrc);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
                video.play().catch(e => console.error("Auto-play blocked", e));
            });
            hls.on(Hls.Events.ERROR, (event, data) => {
                if (data.fatal) {
                    switch (data.type) {
                        case Hls.ErrorTypes.NETWORK_ERROR:
                            console.warn("HLS Network Error, trying to recover...");
                            hls.startLoad();
                            break;
                        case Hls.ErrorTypes.MEDIA_ERROR:
                            console.warn("HLS Media Error, trying to recover...");
                            hls.recoverMediaError();
                            break;
                        default:
                            setError("Lỗi kết nối Camera (Fatal)");
                            console.error("HLS Fatal Error", data);
                            hls.destroy();
                            break;
                    }
                }
            });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            // Safari / Native HLS
            video.src = effectiveSrc;
            video.addEventListener('loadedmetadata', () => {
                video.play().catch(e => console.error("Auto-play blocked", e));
            });
        } else {
            // Standard MP4 or other formats
            video.src = effectiveSrc;
            video.play().catch(e => console.error("Auto-play blocked", e));
        }

        return () => {
            if (hlsRef.current) {
                hlsRef.current.destroy();
            }
        };
    }, [effectiveSrc]);

    // Update Playback Rate
    useEffect(() => {
        if (videoRef.current) {
            videoRef.current.playbackRate = playbackSpeed;
        }
    }, [playbackSpeed]);

    // Controls
    const handleRewind = (seconds: number) => {
        if (videoRef.current) {
            // Ensure we don't seek before buffer start if possible, but browser handles clamping usually
            videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - seconds);
        }
    };

    const handleLive = () => {
        if (videoRef.current) {
            // If HLS, try to jump to live edge from HLS API or just seek to end
            const duration = videoRef.current.duration;
            if (duration && isFinite(duration)) {
                videoRef.current.currentTime = duration - 1; // 1s buffer
            } else {
                // Fallback for live streams where duration might be Infinity
                const buffered = videoRef.current.buffered;
                if (buffered.length > 0) {
                    videoRef.current.currentTime = buffered.end(buffered.length - 1);
                }
            }
            setPlaybackSpeed(1);
        }
    };

    // Zoom & Pan logic
    useEffect(() => {
        if (zoom === 1) {
            setPan({ x: 0, y: 0 });
        }
    }, [zoom]);

    const handleWheel = (e: React.WheelEvent) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.1 : 0.1;
        setZoom(z => Math.min(4, Math.max(1, z + delta)));
    };

    const handleMouseDown = (e: React.MouseEvent) => {
        if (zoom > 1) {
            isDragging.current = true;
            lastPos.current = { x: e.clientX, y: e.clientY };
        }
    };

    const handleMouseMove = (e: React.MouseEvent) => {
        if (isDragging.current && zoom > 1) {
            const dx = e.clientX - lastPos.current.x;
            const dy = e.clientY - lastPos.current.y;
            setPan(p => ({
                x: Math.min(50 * zoom, Math.max(-50 * zoom, p.x + dx)),
                y: Math.min(50 * zoom, Math.max(-50 * zoom, p.y + dy))
            }));
            lastPos.current = { x: e.clientX, y: e.clientY };
        }
    };

    const handleMouseUp = () => { isDragging.current = false; };

    const toggleFullscreen = () => {
        if (!containerRef.current) return;

        if (document.fullscreenElement) {
            document.exitFullscreen();
        } else {
            containerRef.current.requestFullscreen().catch(err => console.error("Fullscreen error", err));
        }
    };

    const handleClose = () => {
        if (document.fullscreenElement) {
            document.exitFullscreen();
        }
        if (onClose) {
            onClose();
        }
    };

    // Fallback if generic iframe
    const isIframe = effectiveSrc.includes('http') && !effectiveSrc.includes('.m3u8') && !effectiveSrc.includes('go2rtc') && !effectiveSrc.endsWith('.mp4');

    return (
        <div
            ref={containerRef}
            className={`relative bg-black group overflow-hidden ${className || ''}`}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => { setIsHovered(false); isDragging.current = false; }}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            style={{
                minHeight: '200px',
                cursor: zoom > 1 ? (isDragging.current ? 'grabbing' : 'grab') : 'default'
            }}
        >
            {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-red-500 bg-black/80 z-20">
                    <AlertCircle size={32} />
                    <span className="text-sm font-bold mt-2">{error}</span>
                </div>
            )}

            {isDemo && (
                <div className="absolute top-2 left-2 px-2 py-0.5 bg-blue-600/50 backdrop-blur rounded text-[10px] uppercase font-bold text-white z-20 pointer-events-none border border-blue-400/30">
                    DEMO MODE
                </div>
            )}

            {/* Close Button - Visible in Fullscreen or via prop */}
            {(isFullscreen || isHovered) && (
                <button
                    onClick={handleClose}
                    className="absolute top-2 right-2 p-2 bg-black/50 hover:bg-black/80 text-white rounded-full z-30 transition-all backdrop-blur"
                    title="Close / Exit Fullscreen"
                >
                    <X size={20} />
                </button>
            )}

            <div
                className="w-full h-full relative transition-transform duration-75 ease-out"
                style={{
                    transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`
                }}
            >
                {isIframe ? (
                    <iframe
                        src={effectiveSrc}
                        className="w-full h-full border-0 pointer-events-none"
                        scrolling="no"
                        title="Camera"
                    />
                ) : (
                    <video
                        ref={videoRef}
                        className="w-full h-full object-contain pointer-events-none"
                        autoPlay
                        muted
                        playsInline
                        crossOrigin="anonymous"
                    />
                )}

                {/* Overlay to catch mouse events over iframe if needed, but pointer-events-none on iframe helps */}
                <div className="absolute inset-0 bg-transparent z-0" />
            </div>

            {/* STATUS BADGE - Shifted down/left if Fullscreen close btn is there */}
            <div className={`absolute top-2 ${isFullscreen ? 'right-14' : 'right-2'} flex gap-1 font-bold text-[10px] pointer-events-none z-10 transition-all`}>
                {playbackSpeed !== 1 && <span className="bg-yellow-500 text-black px-2 py-0.5 rounded shadow animate-pulse">SLOW {playbackSpeed}x</span>}
                {zoom > 1 && <span className="bg-blue-500 text-white px-2 py-0.5 rounded shadow">ZOOM {zoom.toFixed(1)}x</span>}
                {playbackSpeed === 1 && zoom === 1 && !error && <span className="bg-red-600 text-white px-2 py-0.5 rounded shadow flex items-center gap-1"><span className="w-1.5 h-1.5 bg-white rounded-full animate-bounce" /> LIVE</span>}
            </div>

            {/* CONTROLS OVERLAY */}
            <div className={`absolute bottom-0 left-0 right-0 ${isFullscreen ? 'p-4 gap-4' : 'p-1 gap-1'} bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-center transition-all duration-300 z-30 ${isHovered || isFullscreen ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}`}>

                {/* Rewind Controls Group */}
                <div className={`flex items-center ${isFullscreen ? 'gap-2 px-3 py-1' : 'gap-1 px-1.5 py-0.5'} bg-black/40 rounded-full border border-white/10 backdrop-blur`}>
                    {[30, 10, 5].map((s) => (
                        <button key={s} onClick={() => handleRewind(s)} className={`group/btn flex flex-col items-center gap-0.5 ${isFullscreen ? 'min-w-[40px]' : 'min-w-[25px]'} text-white hover:text-orange-400 transition-colors`}>
                            <div className={`${isFullscreen ? 'p-2' : 'p-1'} rounded-full bg-white/10 group-hover/btn:bg-white/20 backdrop-blur`}>
                                <Rewind size={isFullscreen ? 18 : 12} />
                            </div>
                            <span className={`${isFullscreen ? 'text-[10px]' : 'text-[8px]'} font-bold`}>-{s}s</span>
                        </button>
                    ))}
                </div>

                <div className={`${isFullscreen ? 'h-10' : 'h-6'} w-px bg-white/20 ${isFullscreen ? 'mx-0' : 'mx-1'}`}></div>

                {/* Speed & Live Group */}
                <div className={`flex bg-black/40 rounded-full ${isFullscreen ? 'p-1' : 'p-0.5'} border border-white/10 items-center backdrop-blur`}>
                    <button
                        onClick={() => setPlaybackSpeed(playbackSpeed === 0.5 ? 0.25 : 0.5)}
                        className={`${isFullscreen ? 'px-4 py-2 text-xs' : 'px-2 py-1 text-[8px]'} rounded-full font-bold flex items-center gap-1.5 transition-all ${playbackSpeed < 1 ? 'bg-yellow-500 text-black' : 'bg-transparent text-gray-300 hover:text-white'}`}
                    >
                        <Gauge size={isFullscreen ? 16 : 12} />
                        {playbackSpeed < 1 ? `${playbackSpeed}x` : (isFullscreen ? 'SLOW' : '')}
                    </button>

                    <button
                        onClick={handleLive}
                        className={`${isFullscreen ? 'px-4 py-2 text-xs' : 'px-2 py-1 text-[8px]'} rounded-full font-bold flex items-center gap-1.5 transition-all ${playbackSpeed === 1 ? 'bg-red-600 text-white' : 'bg-transparent text-gray-300 hover:text-white'}`}
                    >
                        <Radio size={isFullscreen ? 16 : 12} />
                        {isFullscreen ? 'LIVE' : ''}
                    </button>
                </div>

                <div className={`${isFullscreen ? 'h-10' : 'h-6'} w-px bg-white/20 ${isFullscreen ? 'mx-0' : 'mx-1'}`}></div>

                {/* Zoom Group */}
                <div className={`flex bg-black/40 rounded-full ${isFullscreen ? 'p-2 gap-3' : 'p-1 gap-1'} border border-white/10 items-center backdrop-blur`}>
                    {isFullscreen && <span className="text-[10px] font-bold text-gray-400 uppercase">Zoom</span>}
                    <input
                        type="range"
                        min="1"
                        max="4"
                        step="0.1"
                        value={zoom}
                        onChange={(e) => setZoom(parseFloat(e.target.value))}
                        className={`${isFullscreen ? 'w-32 h-1.5' : 'w-16 h-1'} bg-gray-600 rounded-lg appearance-none cursor-pointer accent-blue-500`}
                    />
                    <span className={`${isFullscreen ? 'text-[10px] w-8' : 'text-[8px] w-6'} text-white text-center font-mono font-bold`}>{zoom.toFixed(1)}x</span>
                </div>

                <div className={`${isFullscreen ? 'h-10' : 'h-6'} w-px bg-white/20 ${isFullscreen ? 'mx-0' : 'mx-1'}`}></div>

                {/* Fullscreen Toggle */}
                <button
                    onClick={toggleFullscreen}
                    className={`${isFullscreen ? 'p-3' : 'p-1.5'} rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors backdrop-blur`}
                    title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                >
                    <Maximize size={isFullscreen ? 20 : 14} />
                </button>
            </div>
        </div>
    );
};
