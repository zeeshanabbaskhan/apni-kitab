import { useState, useEffect, useRef, useCallback } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X, BookOpen, Bookmark, Maximize, Minimize, ArrowLeft, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { getBookProgress, updateBookProgress } from "@/lib/db";

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PDFReaderProps {
  // Blob is sufficient for react-pdf. Keep File compatibility if caller passes it.
  file: Blob | File;
  bookId: string;
  title: string;
  onClose: () => void;
}

const PDFReader = ({ file, bookId, title, onClose }: PDFReaderProps) => {
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [showResume, setShowResume] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartZoom = useRef<number>(1);
  const [docSource, setDocSource] = useState<string | File>(file instanceof File ? file : "");
  const [pageWidth, setPageWidth] = useState<number | undefined>(undefined);
  const [zoom, setZoom] = useState<number>(1);
  const { toast } = useToast();

  useEffect(() => {
    // Check if there's saved progress for this book in IndexedDB
    (async () => {
      const savedPage = await getBookProgress(bookId);
      if (savedPage && savedPage > 1) {
        setPageNumber(savedPage);
        setShowResume(false);
      }
    })();
  }, [bookId]);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
  };

  const goToPrevPage = useCallback(() => {
    setPageNumber((prev) => Math.max(1, prev - 1));
  }, []);

  const goToNextPage = useCallback(() => {
    setPageNumber((prev) => Math.min(numPages, prev + 1));
  }, [numPages]);

  const handleResume = async () => {
    const savedPage = await getBookProgress(bookId);
    if (savedPage) setPageNumber(savedPage);
    setShowResume(false);
  };

  const handleStartFresh = () => {
    setPageNumber(1);
    setShowResume(false);
  };

  // Save progress (persist every change)
  useEffect(() => {
    if (pageNumber >= 1) {
      updateBookProgress(bookId, pageNumber).catch(() => {});
    }
  }, [pageNumber, bookId]);

  // Keyboard navigation: Left Arrow -> Next page, Right Arrow -> Previous page (as requested)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToNextPage();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToPrevPage();
      } else if (e.key === "+" || e.key === "=") {
        // Zoom in
        e.preventDefault();
        setZoom((z) => Math.min(3, Math.round((z + 0.1) * 10) / 10));
      } else if (e.key === "-") {
        // Zoom out
        e.preventDefault();
        setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10));
      } else if (e.key === "0") {
        // Reset zoom
        e.preventDefault();
        setZoom(1);
      } else if (e.key === "Escape" && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [goToNextPage, goToPrevPage]);

  // Touch swipe navigation
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        // Pinch start
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist.current = Math.hypot(dx, dy);
        pinchStartZoom.current = zoom;
        return;
      }
      touchStartX.current = e.touches[0]?.clientX ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist.current) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const factor = dist / (pinchStartDist.current || dist);
        const next = Math.min(3, Math.max(0.5, parseFloat((pinchStartZoom.current * factor).toFixed(2))));
        setZoom(next);
        return;
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDist.current = null;
      }
      if (touchStartX.current == null) return;
      const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
      const deltaX = endX - touchStartX.current;
      const threshold = 50; // px
      if (Math.abs(deltaX) > threshold) {
        if (deltaX < 0) {
          // swipe left -> next page
          goToNextPage();
        } else {
          // swipe right -> previous page
          goToPrevPage();
        }
      }
      touchStartX.current = null;
    };
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    // Wheel-zoom friendly: need non-passive for pinch move to prevent default scrolling
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
    };
  }, [goToNextPage, goToPrevPage, zoom]);

  // Trackpad/mouse wheel zoom (Ctrl/Cmd + wheel -> zoom)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Most browsers send ctrlKey=true for pinch zoom on trackpads
      if (e.ctrlKey) {
        e.preventDefault();
        // deltaY > 0 -> zoom out, deltaY < 0 -> zoom in
        const delta = -e.deltaY; // invert to make positive=zoom in
        const step = delta * 0.0015; // sensitivity
        const next = Math.min(3, Math.max(0.5, parseFloat((zoom * (1 + step)).toFixed(3))));
        setZoom(next);
      }
    };
    el.addEventListener("wheel", onWheel as EventListener, { passive: false });
    return () => el.removeEventListener("wheel", onWheel as EventListener);
  }, [zoom]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const enterFullscreen = () => {
    const target = containerRef.current;
    if (target && !document.fullscreenElement) {
      target.requestFullscreen().catch(() => {});
    }
  };

  const exitFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleBookmark = () => {
    toast({
      title: "Bookmark saved!",
      description: `Page ${pageNumber} has been bookmarked`,
    });
  };

  // Build a safe document source (string URL for Blob or pass File directly)
  useEffect(() => {
    if (file instanceof File) {
      setDocSource(file);
      return;
    }
    const url = URL.createObjectURL(file);
    setDocSource(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Resize handler to fit page width to available viewer area
  useEffect(() => {
    const update = () => {
      const el = viewerRef.current;
      if (!el) return;
      // subtract padding (approx), keep within bounds
      const w = Math.max(200, el.clientWidth - 16);
      setPageWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    if (viewerRef.current) ro.observe(viewerRef.current);
    const onFs = () => setTimeout(update, 50);
    window.addEventListener("resize", update);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  return (
    <div ref={containerRef} className="relative">
      {/* Resume Dialog */}
      {showResume && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <Card className="max-w-md p-6 space-y-4 bg-gradient-to-br from-card to-primary/5">
            <div className="text-center space-y-2">
              <BookOpen className="h-12 w-12 text-primary mx-auto" />
              <h3 className="text-xl font-semibold">Welcome Back!</h3>
              <p className="font-urdu text-lg text-muted-foreground">
                📖 جاری رکھیں جہاں آپ نے چھوڑی تھی؟
              </p>
            </div>
            <div className="flex gap-3">
              <Button onClick={handleResume} className="flex-1">
                Resume Reading
              </Button>
              <Button onClick={handleStartFresh} variant="secondary" className="flex-1">
                Start Fresh
              </Button>
            </div>
          </Card>
        </motion.div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-4 bg-card/50 backdrop-blur-sm p-4 rounded-lg border border-border">
        <div className="flex items-center gap-3">
          <Button onClick={onClose} variant="ghost" size="icon" className="mr-1">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <BookOpen className="h-6 w-6 text-primary" />
          <div>
            <h2 className="font-semibold text-foreground truncate max-w-xs">
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">
              Page {pageNumber} of {numPages}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={handleBookmark} variant="secondary" size="icon">
            <Bookmark className="h-4 w-4" />
          </Button>
          {!isFullscreen ? (
            <Button onClick={enterFullscreen} variant="secondary" size="icon" title="Enter fullscreen">
              <Maximize className="h-4 w-4" />
            </Button>
          ) : (
            <Button onClick={exitFullscreen} variant="secondary" size="icon" title="Exit fullscreen">
              <Minimize className="h-4 w-4" />
            </Button>
          )}
          <Button onClick={onClose} variant="secondary" size="icon">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* PDF Viewer */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="bg-card rounded-lg shadow-lg overflow-auto border border-border max-h-screen"
      >
        <div ref={viewerRef} className="flex justify-center items-start min-h-[60vh] p-2 sm:p-4 bg-muted/20">
          <Document
            file={docSource}
            onLoadSuccess={onDocumentLoadSuccess}
            className="flex justify-center"
          >
            <Page
              pageNumber={pageNumber}
              className="shadow-xl rounded-lg overflow-hidden max-w-full h-auto"
              width={pageWidth ? Math.round(pageWidth * zoom) : undefined}
              renderTextLayer={true}
              renderAnnotationLayer={true}
            />
          </Document>
        </div>

        {/* Navigation Controls */}
        <div className="flex items-center justify-between p-2 sm:p-4 bg-card border-t border-border gap-2">
          <Button
            onClick={goToPrevPage}
            disabled={pageNumber <= 1}
            variant="secondary"
            className="gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="icon"
                title="Zoom out (-)"
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))}
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
              <div className="min-w-[64px] text-center text-sm text-muted-foreground">
                {Math.round(zoom * 100)}%
              </div>
              <Button
                variant="secondary"
                size="icon"
                title="Zoom in (+)"
                onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.1) * 10) / 10))}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
            </div>
            <div className="text-sm font-medium text-muted-foreground">
              {pageNumber} / {numPages}
            </div>
          </div>

          <Button
            onClick={goToNextPage}
            disabled={pageNumber >= numPages}
            variant="secondary"
            className="gap-2"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </motion.div>

      {/* Exit fullscreen floating button (mobile-friendly) */}
      {isFullscreen && (
        <div className="fixed bottom-4 right-4 z-50">
          <Button onClick={exitFullscreen} size="lg" className="gap-2">
            <Minimize className="h-4 w-4" /> Exit Fullscreen
          </Button>
        </div>
      )}
    </div>
  );
};

export default PDFReader;
