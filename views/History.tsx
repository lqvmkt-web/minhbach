import React, { useEffect, useState } from 'react';
import { AppView } from '../types';
import { db, auth } from '../firebase';
import { collection, query, where, orderBy, getDocs, limit } from 'firebase/firestore';
import { ChevronLeft, Calendar, Trophy, Clock } from 'lucide-react';

interface HistoryProps {
  onNavigate: (view: AppView) => void;
}

interface MatchHistoryItem {
  id: string;
  type: string;
  subType: string;
  createdAt: any;
  players: { name: string; score: number }[];
  winnerIndex: number;
}

export const History: React.FC<HistoryProps> = ({ onNavigate }) => {
  const [matches, setMatches] = useState<MatchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchHistory = async () => {
      if (!auth.currentUser) return;

      try {
        // Query matches created by current user, ordered by date desc
        const q = query(
          collection(db, "matches"),
          where("userId", "==", auth.currentUser.uid),
          orderBy("createdAt", "desc"),
          limit(20)
        );

        const querySnapshot = await getDocs(q);
        const fetchedMatches: MatchHistoryItem[] = [];
        querySnapshot.forEach((doc) => {
          fetchedMatches.push({ id: doc.id, ...doc.data() } as MatchHistoryItem);
        });
        setMatches(fetchedMatches);
      } catch (error) {
        console.error("Error fetching history:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, []);

  const formatDate = (timestamp: any) => {
    if (!timestamp) return '';
    const date = timestamp.toDate();
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }).format(date);
  };

  return (
    <div className="w-full h-screen bg-gray-900 text-white flex flex-col p-4 md:p-8 overflow-hidden">
      <div className="w-full max-w-4xl mx-auto flex flex-col h-full">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <button 
            onClick={() => onNavigate(AppView.HOME)}
            className="p-2 bg-gray-800 rounded-full hover:bg-gray-700 transition"
          >
            <ChevronLeft size={24} />
          </button>
          <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-orange-400 to-amber-300">
            Lịch sử trận đấu
          </h1>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto pr-2 no-scrollbar">
          {loading ? (
             <div className="flex justify-center items-center h-64">
               <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-orange-500"></div>
             </div>
          ) : matches.length === 0 ? (
            <div className="text-center text-gray-500 mt-20">
              <Calendar size={64} className="mx-auto mb-4 opacity-50"/>
              <p className="text-xl">Chưa có trận đấu nào được lưu.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {matches.map((match) => (
                <div key={match.id} className="bg-gray-800 rounded-xl p-4 md:p-6 border border-gray-700 shadow-lg hover:border-orange-500/50 transition-colors">
                  <div className="flex justify-between items-start mb-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-orange-500/20 rounded-lg text-orange-400 font-bold text-xs uppercase tracking-wider">
                         {match.type}
                      </div>
                      <span className="text-gray-400 text-sm font-mono">{match.subType}</span>
                    </div>
                    <div className="text-xs text-gray-500 flex items-center gap-1">
                      <Clock size={12} /> {formatDate(match.createdAt)}
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    {/* Player 1 */}
                    <div className={`flex-1 text-center ${match.winnerIndex === 0 ? 'text-white' : 'text-gray-400'}`}>
                      <p className="font-bold truncate text-lg">{match.players[0].name}</p>
                      <p className={`text-4xl font-black ${match.winnerIndex === 0 ? 'text-orange-500' : 'text-gray-600'}`}>
                        {match.players[0].score}
                      </p>
                    </div>

                    <div className="px-4 text-gray-600 font-black text-xl">-</div>

                    {/* Player 2 */}
                    <div className={`flex-1 text-center ${match.winnerIndex === 1 ? 'text-white' : 'text-gray-400'}`}>
                      <p className="font-bold truncate text-lg">{match.players[1].name}</p>
                      <p className={`text-4xl font-black ${match.winnerIndex === 1 ? 'text-orange-500' : 'text-gray-600'}`}>
                        {match.players[1].score}
                      </p>
                    </div>
                  </div>
                  
                  {match.winnerIndex !== -1 && (
                    <div className="mt-4 pt-3 border-t border-gray-700 flex justify-center">
                       <span className="text-sm text-yellow-500 flex items-center gap-1">
                          <Trophy size={14} /> Thắng: {match.players[match.winnerIndex].name}
                       </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};