# Roblox Shorts + Ollama

Video üretim şablonu `template/` klasöründe. Yerel Ollama bağlantısı için Node.js 20+ yeterli; ek npm paketi gerekmez.

## Ollama bağlantısını kontrol et

Ollama servisini başlat:

```powershell
ollama serve
```

Başka bir terminalde:

```powershell
cd template
node ollama.mjs check
```

Varsayılan model `qwen3:4b-instruct`. Model yüklü değilse `ollama pull qwen3:4b-instruct` ile indir. Projeden prompt göndermek için:

```powershell
node ollama.mjs chat "Roblox Shorts için üç kısa aile komedisi fikri ver"
node ollama.mjs chat --model gemma4:12b "Bu fikri daha komik hale getir"
```

`OLLAMA_HOST` ile API adresi, `OLLAMA_MODEL` ile varsayılan model değiştirilebilir. Varsayılan adres `http://127.0.0.1:11434`.

## Video üretimi

Ollama hikâye fikri ve metni üretmek için kullanılabilir. Üretilen içerik, render öncesi `story.json` içindeki proje planına aktarılmalı; sahne ve video akışı mevcut `plan-scene.mjs` ve `render.mjs` komutlarıyla yürür. Ollama bağlantısı render motorunun çalışması için zorunlu değildir.
