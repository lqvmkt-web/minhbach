import { useState, useEffect } from 'react';
import { MatchConfig, MatchState } from '../types';

const INITIAL_STATE: MatchState = {
    scores: [0, 0],
    innings: 1,
    currentPlayerIndex: 0,
    history: [],
    startTime: 0,
    timer: 0,
    isPaused: false,
    highRuns: [0, 0],
    averages: [0, 0],
    currentRun: 0,
    isShotClockPaused: false,
    startingPlayerIndex: 0
};

// Hàm tạo âm thanh beep
const playBeep = (type: 'slow' | 'fast') => {
    try {
        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(type === 'fast' ? 1200 : 800, ctx.currentTime);

        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + 0.1);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start();
        osc.stop(ctx.currentTime + 0.1);
    } catch (e) { console.error("Audio error", e); }
};

export const useScoreboardLogic = (config: MatchConfig, onReset: (config: MatchConfig) => void, liveRate?: number) => {
    const [state, setGameState] = useState<MatchState>(INITIAL_STATE);
    const [targetScore, setTargetScore] = useState(config.targetScore || 0);
    const [shotClock, setShotClock] = useState(40);
    const [timeFee, setTimeFee] = useState(0);

    // Làm tròn tiền theo bội số 1.000đ.
    // Quy tắc: nếu phần lẻ > 500đ thì làm tròn lên 1.000đ, ngược lại làm tròn xuống.
    const roundTo1000 = (v: number) => {
        const n = Math.max(0, Number(v) || 0);
        const base = Math.floor(n / 1000) * 1000;
        const rem = n - base;
        return base + (rem > 500 ? 1000 : 0);
    };

    useEffect(() => {
        const interval = setInterval(() => {
            if (state.isPaused) return;

            // --- LOGIC SHOT CLOCK ---
            // --- LOGIC SHOT CLOCK ---
            setShotClock(prev => {
                if (state.startTime > 0 && prev > 0 && !state.isShotClockPaused) {
                    const newValue = prev - 1;
                    if (newValue <= 10 && newValue > 0) {
                        playBeep(newValue <= 5 ? 'fast' : 'slow');
                    }
                    return newValue;
                }
                return prev;
            });

            // --- LOGIC TÍNH TIỀN (CẬP NHẬT) ---
            if (state.startTime > 0) {
                const now = Date.now();
                const durationSecs = Math.floor((now - state.startTime) / 1000);
                const rate = (liveRate ?? Number((config as any).hourlyRate)) || 60000; // Ưu tiên liveRate từ parent

                // Tính tiền theo block 6 giây
                const blocks = Math.ceil(durationSecs / 6);
                const fee = Math.round(blocks * (rate / 600));
                setTimeFee(fee);
            }
        }, 1000);
        return () => clearInterval(interval);
    }, [state.isPaused, state.startTime, config.hourlyRate, state.isShotClockPaused]);

    const handleScore = (points: number) => {
        setGameState(prev => {
            const newScores = [...prev.scores];
            newScores[prev.currentPlayerIndex] += points;
            if (newScores[prev.currentPlayerIndex] < 0) newScores[prev.currentPlayerIndex] = 0;

            const newCurrentRun = prev.currentRun + points;
            const newHighRuns = [...prev.highRuns];
            if (newCurrentRun > newHighRuns[prev.currentPlayerIndex]) {
                newHighRuns[prev.currentPlayerIndex] = newCurrentRun;
            }

            const newAverages = [...prev.averages];
            newAverages[prev.currentPlayerIndex] = newScores[prev.currentPlayerIndex] / Math.max(1, prev.innings);

            return {
                ...prev,
                scores: newScores,
                currentRun: newCurrentRun,
                highRuns: newHighRuns,
                averages: newAverages,
                history: [...prev.history, { playerIndex: prev.currentPlayerIndex, points: points, inning: prev.innings }]
            };
        });
        if (points > 0) setShotClock(40);
    };

    const switchTurn = (nextPlayerIndex?: number) => {
        setGameState(prev => {
            const nextIndex = nextPlayerIndex !== undefined ? nextPlayerIndex : (prev.currentPlayerIndex + 1) % config.players.length;
            const starter = prev.startingPlayerIndex ?? 0;
            const nextInning = nextIndex === starter ? prev.innings + 1 : prev.innings;
            return { ...prev, currentPlayerIndex: nextIndex, innings: nextInning, currentRun: 0 };
        });
        setShotClock(40);
    };

    const startMatch = (playerIndex: number, names: string[], setNames: any) => {
        if (state.startTime === 0) {
            setGameState(prev => ({ ...prev, startTime: Date.now(), startingPlayerIndex: playerIndex }));
        }
    };

    const resetGameLocalState = (names: string[], setNames: any) => {
        setGameState({ ...INITIAL_STATE, startTime: 0 });
        setShotClock(40);
        setTargetScore(config.targetScore || 0);
    };

    const setState = (newState: MatchState) => {
        setGameState({
            ...newState,
            startTime: newState.startTime || 0
        });
    };

    return { state, setState, isMatchStarted: state.startTime > 0, targetScore, setTargetScore, shotClock, setShotClock, timeFee, handleScore, switchTurn, startMatch, resetGameLocalState };
};