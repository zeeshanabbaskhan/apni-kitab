import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Send, X, Sparkles, BookText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface AIChatProps {
  onClose: () => void;
}

const AIChat = ({ onClose }: AIChatProps) => {
  const HISTORY_KEY = "aiChatHistory-v1";
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "السلام علیکم! میں آپ کی کتابوں کے بارے میں مدد کر سکتی ہوں۔ آپ مجھ سے کتابیں تلاش کر سکتے ہیں یا کسی کتاب کے بارے میں بات کر سکتے ہیں۔",
    },
  ]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  // Use the provided Gemini endpoint and key
  const API_URL = useMemo(
    () =>
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" +
      "AIzaSyB_JcwyyvAk77_FO1ik3pEKi43FiemAAdg",
    []
  );

  async function askGemini(prompt: string): Promise<string> {
    // Keep the answer brief and in the same language as the prompt
    const systemPrompt =
      "Be concise. Keep answers under 3 short sentences. and give url of books if requested.";

    const body = {
      contents: [
        {
          role: "user",
          parts: [{ text: `${systemPrompt}\n\nUser: ${prompt}` }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 120,
        temperature: 0.7,
        topP: 0.9,
      },
    };

    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Request failed: ${res.status}`);
    }
    const data = await res.json();
    type Part = { text?: string };
    const parts: Part[] | undefined = data?.candidates?.[0]?.content?.parts;
    const text =
      (Array.isArray(parts) ? parts.map((p) => p?.text ?? "").join("") : "") ||
      parts?.[0]?.text ||
      "Sorry, I could not generate a response.";
    return String(text).trim();
  }

  // Load previous chat from local storage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Message[];
        if (Array.isArray(parsed) && parsed.every(m => m && typeof m.content === "string" && (m.role === "user" || m.role === "assistant"))) {
          setMessages(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Persist chat history whenever it changes (keep last 200 messages max)
  useEffect(() => {
    try {
      const trimmed = messages.slice(-200);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore storage errors
    }
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim()) return;

    const userMessage: Message = { role: "user", content: input };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsTyping(true);

    try {
      const reply = await askGemini(input);
      const assistantMessage: Message = { role: "assistant", content: reply };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (e) {
      const assistantMessage: Message = {
        role: "assistant",
        content: "I'm having trouble reaching the AI service. Please try again.",
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-border bg-gradient-to-r from-primary/10 to-secondary/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-full">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">AI Assistant</h3>
              <p className="text-xs font-urdu text-muted-foreground">آپ کی مددگار</p>
            </div>
          </div>
          <Button onClick={onClose} variant="ghost" size="icon">
            <X className="h-5 w-5" />
          </Button>
        </div>
      </div>

      {/* Messages */}
      <ScrollArea className="flex-1 p-4">
        <div className="space-y-4">
          {messages.map((message, index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.1 }}
            >
              <Card
                className={`p-3 ${
                  message.role === "user"
                    ? "ml-8 bg-primary/10 border-primary/20"
                    : "mr-8 bg-secondary/10 border-secondary/20"
                }`}
              >
                <p className={`text-sm ${message.content.match(/[\u0600-\u06FF]/) ? "font-urdu text-right" : ""}`}>
                  {message.content}
                </p>
              </Card>
            </motion.div>
          ))}

          {isTyping && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <div className="flex gap-1">
                <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <span className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
              <span className="text-sm">Typing...</span>
            </motion.div>
          )}
        </div>
      </ScrollArea>

      {/* Quick Actions */}
      <div className="p-3 border-t border-border bg-muted/20">
        <div className="flex gap-2 mb-3 overflow-x-auto pb-2">
          <Button
            variant="secondary"
            size="sm"
            className="text-xs whitespace-nowrap"
            onClick={() => setInput("Find me a interesting book")}
          >
            <BookText className="h-3 w-3 mr-1" />
            Find Interesting Books
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="text-xs whitespace-nowrap font-urdu"
            onClick={() => setInput("مجھے شاعری کی کتاب چاہیے")}
          >
            شاعری تلاش کریں
          </Button>
        </div>

        {/* Input */}
        <div className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Ask about books..."
            className="flex-1"
          />
          <Button onClick={handleSend} size="icon" disabled={!input.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default AIChat;
