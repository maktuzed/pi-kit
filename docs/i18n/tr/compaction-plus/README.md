# compaction-plus

🌐 **Languages:** 🇬🇧 [English](../../en/README.md) · 🇨🇳 [简体中文](../../zh-CN/README.md) · 🇪🇸 [Español](../../es/README.md) · 🇯🇵 [日本語](../../ja/README.md) · 🇧🇷 [Português (BR)](../../pt-BR/README.md) · 🇩🇪 [Deutsch](../../de/README.md) · 🇫🇷 [Français](../../fr/README.md) · 🇰🇷 [한국어](../../ko/README.md) · 🇷🇺 [Русский](../../ru/README.md) · 🇹🇷 [Türkçe](../README.md)

Tek uzantıda handoff sıkıştırma ve canlı bağlam hijyeni. Ayar yok; testler repo kökünde `npm test`.

## 1. Handoff — `session_before_compact`

8 bölümlü şablonumuzla Pi'nin açık `compact()` işlevini çağırır:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

Şablon, kesin imzaları ve kısa kritik kod parçalarını (en fazla 10 satır, tam liste yok), başarısız denemelerin kesin hatalarını ve gerçek doğrulama sonuçlarını korur — böylece halef ne hataları tekrarlar ne de dosyaları körü körüne yeniden okur.

- **Özetleyici girdisi:** iletiler içeriğe göre filtrelenmez; Pi her araç çıktısını 2000 karaktere kırpar. Eklenti yalnızca nesne olmayan `toolCall.arguments` değerini `{}` yapar (aksi halde Pi'nin `Object.entries` çağrısı hata verir).
- **Çağrı parametreleri:** `thinkingLevel: "low"`, 300 sn zaman aşımı, `settings.retry` yeniden deneme politikası, yalnızca `generation hit the token cap` durumunda bir tekrar. Oturumun `max` akıl yürütmesi kullanılmaz — token bütçesini tüketiyordu.
- **Sonuç:** özetten önce devir önsözü ve `details.method: "handoff"` (ayrıca yerel `readFiles` / `modifiedFiles`).
- **Yedek:** herhangi bir hata sessizce standart Pi sıkıştırmasına devreder (elle `/compact` için UI uyarısı). Asla iptal etmez.

## 2. Bağlam hijyeni — `turn_end`

Yalnızca `outcome === "completed"` üzerinde çalışır. Günlükte veya gelen `event.entries` taslaklarında zaten değiştirilmiş hedeflere dokunmaz; bir hedef tur başına en fazla bir taslak alır.

### Bayat `read` sonuçlarını atma

Eski bir `read` sonucu, belirli nedenli kısa bir bildirimle şu durumlarda değiştirilir:
- dosya daha sonra başarılı bir `edit` veya `write` ile değiştirildiyse (`modified`, `nestedCalls` içindeki iç içe çağrılar dahil);
- daha önceki aralığı kapsayan bir aralıkla yeniden okunduysa (`reread`; kısmi okuma tam okumayı asla atmaz);
- okumadan sonra `mtime` ile diskte değiştiyse veya silindiyse (`modifiedOnDisk` — yalnızca hâlâ etkin okumalar için kontrol).

Yollar `cwd` üzerinden `realpath` ile kanonikleştirilir (göreli yollar, `~`, sembolik bağlar). Aralıklar Pi'nin çıktı kırpmasını dikkate alır.

### Eski komut çıktılarını budama

- `read` **hariç** — yalnızca yukarıdaki atma mantığı yönetir. Koruma penceresi: günlük sonundan ~40.000 token çıktı.
- **50** token ve üzerindeki eski çıktılar `[Output truncated - N tokens; command: "..."]` artı metnin **son ~800 karakteri** ile değiştirilir. `bash` için kuyrukta test özetleri, `Command exited with code N` ve `Full output: <dosya>` (Pi'nin büyük çıktıda eklediği) kalır.
- Düzenlemeler **net token tasarrufuna** göre sıralanır (`kaynak − değiştirme`); tasarrufsuz değiştirmeler atlanır. Net ≥ **20.000** token ve tur başına en fazla **120** düzenleme ile toplu uygulanır.
- Korumalı: `skill` çağrıları, `SKILL.md` / `skills/*` yolları (iç içe dahil), `<skill ...>` içeren metin ve zaten değiştirilmiş bildirimler.

## Durum ve güvenlik

Düzenleme geçmişi her turda oturum günlüğünden türetilir (durumsuz). Bellekte yalnızca bir `capturedInputs` Map'i (FIFO, en fazla 2048) `read`/`edit`/`write`/`skill`/`bash` için etkin `input` tutar — Pi büyük iç içe bağımsız değişkenleri atlarsa veya bir `tool_call` kancası `input` değiştirirse diye. `/reload` sonrası boşalır ve araç çağrılarıyla yeniden dolar.

Asla `cancel: true` döndürmez, `ctx.abort()` çağırmaz, çıkmaz sokak işareti yazmaz; iç hatalar yakalanır ve turu engellemez.
