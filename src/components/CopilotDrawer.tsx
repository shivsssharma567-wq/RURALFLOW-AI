import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, X } from 'lucide-react';
import { streamCopilotQuestion } from '../lib/api';

interface Message {
  role: 'user' | 'assistant';
  text: string;
}

export function CopilotDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      text: 'Ask me about your active orders, delivery grouping opportunities, vehicle utilization, driver workloads, delay risks, or cost savings. All answers use your live business records.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!open) return null;

  const suggestions = [
    'Which deliveries should I combine today?',
    'How can I reduce today’s delivery cost?',
    'Which driver has the highest workload?',
    'Which orders are likely to be delayed?',
    'How much did I save across my routes?',
  ];

  const sendQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }, { role: 'assistant', text: '' }]);
    setInput('');
    setLoading(true);
    try {
      await streamCopilotQuestion(trimmed, (delta) => {
        setMessages((prev) => {
          const next = [...prev];
          const lastIdx = next.length - 1;
          if (lastIdx >= 0 && next[lastIdx].role === 'assistant') {
            next[lastIdx] = { role: 'assistant', text: next[lastIdx].text + delta };
          }
          return next;
        });
      });
    } catch (err: any) {
      setMessages((prev) => {
        const next = [...prev];
        const lastIdx = next.length - 1;
        const errMsg = `Unable to complete AI analysis: ${err.message}`;
        if (lastIdx >= 0 && next[lastIdx].role === 'assistant' && !next[lastIdx].text) {
          next[lastIdx] = { role: 'assistant', text: errMsg };
          return next;
        }
        return [...next, { role: 'assistant', text: errMsg }];
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex justify-end">
      <div className="w-full max-w-md bg-white h-full border-l border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-800" />
            <div>
              <h2 className="text-base font-bold text-slate-900">RuralFlow Copilot</h2>
              <p className="text-xs text-slate-500">Grounded in your live logistics data</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => {
            if (m.role === 'assistant' && !m.text && loading && idx === messages.length - 1) {
              return (
                <div key={idx} className="text-xs text-slate-500 px-2">
                  Analyzing your orders, routes, and cost parameters...
                </div>
              );
            }
            return (
              <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-emerald-800 text-white'
                      : 'bg-slate-100 text-slate-800 border border-slate-200'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        <div className="px-4 py-2 border-t border-slate-100 flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => sendQuestion(s)}
              disabled={loading}
              className="text-[11px] px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer text-left"
            >
              {s}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="p-4 border-t border-slate-200 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about routes, savings, or delays..."
            className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="p-2.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
