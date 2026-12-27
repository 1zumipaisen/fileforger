# FileForge Lite
No npm packages. Conversion and transcription run in the visitor's browser (internet needed to load the tools).

    docker build -t fileforge-lite .
    docker run -d -p 3000:3000 -v fileforge-lite-data:/app/data --name fileforge-lite fileforge-lite

Sharing limits: 25 MB a file, 500 MB in total.
Not supported: DOC, PPTX, DOCX to PDF, MP3 output. Text to PDF handles Latin letters only.
