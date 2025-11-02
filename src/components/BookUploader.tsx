import { useRef } from "react";
import { motion } from "framer-motion";
import { Upload, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

interface BookUploaderProps {
  onFileUpload: (file: File) => void;
}

const BookUploader = ({ onFileUpload }: BookUploaderProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Some browsers on Windows may not set the correct MIME type for local files.
    const isPdfByMime = file.type === "application/pdf" || file.type.startsWith("application/pdf");
    const isPdfByName = file.name.toLowerCase().endsWith(".pdf");

    if (isPdfByMime || isPdfByName) {
      onFileUpload(file);
      toast({
        title: "Book uploaded successfully!",
        description: `${file.name} is ready to read`,
      });
    } else {
      toast({
        title: "Invalid file type",
        description: "Please upload a PDF file",
        variant: "destructive",
      });
    }
  };

  const handleClick = () => {
    fileInputRef.current?.click();
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.2 }}
    >
      <Card
        className="border-2 border-dashed border-primary/30 hover:border-primary/60 transition-all cursor-pointer p-12 text-center bg-gradient-to-br from-background to-muted/50"
        onClick={handleClick}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf"
          onChange={handleFileChange}
          className="hidden"
        />
        
        <motion.div
          animate={{ rotate: [0, 5, -5, 0] }}
          transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
          className="mb-6"
        >
          <div className="relative inline-block">
            <FileText className="h-20 w-20 text-primary mx-auto" />
            <motion.div
              animate={{ scale: [1, 1.2, 1] }}
              transition={{ duration: 2, repeat: Infinity }}
              className="absolute -top-2 -right-2"
            >
              <Upload className="h-8 w-8 text-secondary" />
            </motion.div>
          </div>
        </motion.div>

        <h3 className="text-2xl font-semibold mb-2 text-foreground">
          Upload Your Book
        </h3>
        <p className="text-lg font-urdu text-muted-foreground mb-4">
          اپنی کتاب یہاں اپ لوڈ کریں
        </p>
        <p className="text-sm text-muted-foreground mb-6">
          Click to browse or drag and drop your PDF file here
        </p>

        <Button size="lg" className="gap-2">
          <Upload className="h-5 w-5" />
          Choose PDF File
        </Button>
      </Card>
    </motion.div>
  );
};

export default BookUploader;
