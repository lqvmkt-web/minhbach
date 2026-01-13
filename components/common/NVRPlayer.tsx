import React, { useRef, useState } from 'react';
import { Rewind, Gauge } from 'lucide-react';

interface NVRPlayerProps {
    url?: string;
    className?: string;
}

export const NVRPlayer: React.FC<NVRPlayerProps> = ({ url, className }) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [playbackSpeed, setPlaybackSpeed] = useState(1);

    const handleRewind = (seconds: number) => {
        if (videoRef.current) {
            const newTime = Math.max(0, videoRef.current.currentTime - seconds);
            videoRef.current.currentTime = newTime;
        }
    };

    const toggleSlowMotion = () => {
        if (videoRef.current) {
            const newSpeed = playbackSpeed === 1 ? 0.5 : 1;
            videoRef.current.playbackRate = newSpeed;
            setPlaybackSpeed(newSpeed);
        }
    };

    if (!url) {
        return (
            <div className={`w-full h-full flex items-center justify-center bg-gray-800 ${className}`}>
                <span className="text-gray-500 font-bold">No Camera Signal</span>
            </div>
        );
    }

    return (
        <div className={`w-full h-full relative group bg-black overflow-hidden ${className}`}>
            <video
                ref={videoRef}
                src={url}
                className="w-full h-full object-contain"
                autoPlay
                muted
                playsInline
                loop
                controls={false}
                onError={(e) => console.error("Video Error", e)}
            />

            <span className="absolute top-2 right-2 bg-red-600 text-white text-[10px] px-2 py-0.5 font-bold rounded shadow animate-pulse z-10 pointer-events-none">
                {playbackSpeed < 1 ? 'SLOW 0.5x' : 'LIVE'}
            </span>

            {/* OVERLAY CONTROLS */}
            <div className="absolute bottom-0 left-0 right-0 p-2 bg-gradient-to-t from-black/80 to-transparent flex justify-center items-center gap-4 opacity-0 group-hover:opacity-100 transition-opacity duration-300 z-20">
                <button
                    onClick={(e) => { e.stopPropagation(); handleRewind(20); }}
                    className="flex flex-col items-center justify-center text-white hover:text-orange-400 active:scale-95 transition-all"
                    title="Lui 20 giây"
                >
                    <div className="relative">
                        <Rewind size={20} />
                        <span className="absolute -top-1 -right-2 text-[8px] font-black bg-gray-700 px-0.5 rounded border border-gray-500 shadow">20</span>
                    </div>
                </button>

                <button
                    onClick={(e) => { e.stopPropagation(); handleRewind(10); }}
                    className="flex flex-col items-center justify-center text-white hover:text-orange-400 active:scale-95 transition-all"
                    title="Lui 10 giây"
                >
                    <div className="relative">
                        <Rewind size={24} />
                        <span className="absolute -top-1 -right-2 text-[9px] font-black bg-gray-700 px-0.5 rounded border border-gray-500 shadow">10</span>
                    </div>
                </button>

                <button
                    onClick={(e) => { e.stopPropagation(); toggleSlowMotion(); }}
                    className={`flex items-center gap-1 px-2 py-1 rounded border shadow transition-all ${playbackSpeed === 0.5 ? 'bg-orange-600 border-orange-400 text-white' : 'bg-white/10 border-white/20 text-white hover:bg-white/20'}`}
                    title="Tốc độ 0.5x"
                >
                    <Gauge size={18} />
                    <span className="text-[10px] font-bold w-6">{playbackSpeed}x</span>
                </button>
            </div>
        </div>
    );
};
