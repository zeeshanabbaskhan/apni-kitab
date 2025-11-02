import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { BookHeart, Upload, Sparkles, MessageCircle, LibraryBig, Trash2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import BookUploader from "@/components/BookUploader";
import PDFReader from "@/components/PDFReader";
import AIChat from "@/components/AIChat";
import { addBook, getBookBlob, listBooks, deleteBook, type StoredBookMeta, getLastOpenedId, setLastOpenedId, changeStorageDirectory } from "@/lib/db";
import { useToast } from "@/hooks/use-toast";

const Index = () => {
  const [books, setBooks] = useState<StoredBookMeta[]>([]);
  const [current, setCurrent] = useState<{ id: string; blob: Blob; title: string } | null>(null);
  const [showChat, setShowChat] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    // Load existing books on start
    (async () => {
      try {
        const list = await listBooks();
        setBooks(list);
        // Auto-open last opened book if available (and readable from disk)
        const lastId = await getLastOpenedId();
        const toOpen = lastId ? list.find(b => b.id === lastId) : undefined;
        const candidate = toOpen ?? list[0];
        if (candidate) {
          const blob = await getBookBlob(candidate.id);
          if (blob) {
            setCurrent({ id: candidate.id, blob, title: candidate.name });
          }
        }
      } catch (err) {
        console.warn("Library unavailable (IndexedDB?)", err);
        setBooks([]);
      }
    })();
  }, []);

  const handleFileUpload = async (file: File) => {
    try {
      const meta = await addBook(file);
      const blob = (await getBookBlob(meta.id)) || file;
      try {
        const list = await listBooks();
        setBooks(list);
      } catch (e) {
        // ignore list failure here; already opened reader
      }
      if (blob) {
        setCurrent({ id: meta.id, blob, title: meta.name });
        await setLastOpenedId(meta.id);
      }
    } catch (err) {
      console.error("Failed to save to library, opening session-only", err);
      setCurrent({ id: "session", blob: file, title: file.name });
      toast({
        title: "Opened without saving",
        description: "Could not save to local folder (permission or browser support).",
      });
    }
  };

  const openBook = async (book: StoredBookMeta) => {
    const blob = await getBookBlob(book.id);
    if (blob) {
      setCurrent({ id: book.id, blob, title: book.name });
      await setLastOpenedId(book.id);
    }
  };

  const removeBook = async (book: StoredBookMeta) => {
    const ok = window.confirm(`Delete "${book.name}" from your library?`);
    if (!ok) return;
    await deleteBook(book.id);
    const list = await listBooks();
    setBooks(list);
    if (current?.id === book.id) setCurrent(null);
    toast({ title: "Book removed", description: book.name });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-muted to-secondary/20">
      {/* Header */}
      <header className="border-b border-border/50 backdrop-blur-sm bg-background/80 sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-3"
          >
            <BookHeart className="h-8 w-8 text-primary" />
            <div>
              <h1 className="text-2xl font-bold bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                Meri Kitaab
              </h1>
              <p className="text-sm font-urdu text-muted-foreground">میری کتاب</p>
            </div>
          </motion.div>
          
          <Button
            onClick={() => setShowChat(!showChat)}
            className="gap-2"
            variant={showChat ? "secondary" : "default"}
          >
            <MessageCircle className="h-4 w-4" />
            <span className="hidden sm:inline">AI Assistant</span>
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        {!current ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-4xl mx-auto"
          >
            {/* Welcome Section */}
            <div className="text-center mb-12 space-y-4">
              <motion.div
                animate={{ y: [0, -10, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                className="inline-block"
              >
                <Sparkles className="h-12 w-12 text-primary mx-auto mb-4" />
              </motion.div>
              
              <h2 className="text-4xl md:text-5xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
                Welcome to Your Reading Space
              </h2>
              
              <p className="text-xl font-urdu text-muted-foreground leading-relaxed">
                خوش آمدید! اپنی پسندیدہ کتاب اپ لوڈ کریں اور پڑھنا شروع کریں
              </p>
              
              <Card className="p-6 bg-gradient-to-br from-primary/5 to-secondary/5 border-primary/20">
                <p className="text-sm text-muted-foreground italic">
                  "کتابیں بہترین دوست ہوتی ہیں"
                </p>
              </Card>
            </div>

            {/* Upload Section */}
            <BookUploader onFileUpload={handleFileUpload} />
            <div className="flex justify-center mt-3">
              <Button variant="secondary" size="sm" onClick={async () => {
                const ok = await changeStorageDirectory();
                toast({ title: ok ? "Storage folder updated" : "Folder not changed", description: ok ? "New books will be saved there" : "We need permission to access the folder." });
              }}>
                Change storage folder
              </Button>
            </div>

            {/* Library Section */}
            <div className="mt-12">
              <div className="flex items-center gap-2 mb-4">
                <LibraryBig className="h-6 w-6 text-primary" />
                <h3 className="text-xl font-semibold">Your Library</h3>
              </div>
              {books.length === 0 ? (
                <Card className="p-6 flex items-center gap-3 text-muted-foreground">
                  <FolderOpen className="h-5 w-5" />
                  <div>No books yet. Upload a PDF to get started.</div>
                </Card>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {books.map((b) => (
                    <Card key={b.id} className="p-4 flex flex-col justify-between">
                      <div>
                        <div className="font-medium truncate" title={b.name}>{b.name}</div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Page {b.lastPage ?? 1}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-4">
                        <Button className="flex-1" onClick={() => openBook(b)}>
                          Open
                        </Button>
                        <Button variant="destructive" size="icon" onClick={() => removeBook(b)} title="Remove from library">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Features Grid */}
            <div className="grid md:grid-cols-3 gap-6 mt-12">
              <FeatureCard
                icon={<BookHeart className="h-8 w-8" />}
                title="Smart Reading"
                titleUrdu="ہوشیار پڑھنا"
                description="Resume where you left off"
              />
              <FeatureCard
                icon={<Sparkles className="h-8 w-8" />}
                title="AI Assistant"
                titleUrdu="AI مددگار"
                description="Get book recommendations"
              />
              <FeatureCard
                icon={<Upload className="h-8 w-8" />}
                title="Easy Upload"
                titleUrdu="آسان اپ لوڈ"
                description="Support for PDF books"
              />
            </div>
          </motion.div>
        ) : (
          <PDFReader file={current.blob} bookId={current.id} title={current.title} onClose={() => setCurrent(null)} />
        )}
      </main>

      {/* AI Chat Sidebar */}
      {showChat && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 20 }}
          className="fixed right-0 top-0 h-full w-full md:w-96 bg-background border-l border-border shadow-2xl z-50"
        >
          <AIChat onClose={() => setShowChat(false)} />
        </motion.div>
      )}
    </div>
  );
};

const FeatureCard = ({
  icon,
  title,
  titleUrdu,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  titleUrdu: string;
  description: string;
}) => (
  <motion.div
    whileHover={{ scale: 1.05, y: -5 }}
    transition={{ type: "spring", stiffness: 300 }}
  >
    <Card className="p-6 text-center space-y-3 bg-card/50 backdrop-blur-sm border-primary/20 hover:border-primary/40 transition-colors">
      <div className="text-primary mx-auto w-fit">{icon}</div>
      <div>
        <h3 className="font-semibold text-foreground">{title}</h3>
        <p className="text-sm font-urdu text-muted-foreground">{titleUrdu}</p>
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
    </Card>
  </motion.div>
);

export default Index;
