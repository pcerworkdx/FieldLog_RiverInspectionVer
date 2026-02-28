const $ = (id) => document.getElementById(id);
let db, currentGeo = null, currentFile = null, currentHeading = "-";

// 1. データベース準備（既存DB互換を維持）
const req = indexedDB.open("offline_field_log_v6", 1);
req.onupgradeneeded = (e) => {
    const d = e.target.result;
    if (!d.objectStoreNames.contains("surveys")) d.createObjectStore("surveys", { keyPath: "id", autoIncrement: true });
    if (!d.objectStoreNames.contains("lists")) d.createObjectStore("lists", { keyPath: "id", autoIncrement: true });
};
req.onsuccess = (e) => { 
    db = e.target.result; 
    renderTable(); 
    loadLists(); 
};

// 2. CSV読込 (A:地点, B:小区分, C:調査部位, D:項目 — E～Iは入力フィールドのためリスト不要)
function handleCSVImport(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        const text = e.target.result;
        const lines = text.split(/\r\n|\n/);
        const locations = new Set(), sub = new Set(), surveyParts = new Set(), items = new Set();
        lines.forEach((line, i) => {
            if (!line || i === 0) return; // ヘッダー行スキップ
            const cols = line.split(",");
            if (cols[0] && cols[0].trim()) locations.add(cols[0].trim());
            if (cols[1] && cols[1].trim()) sub.add(cols[1].trim());
            if (cols.length >= 3 && cols[2] && cols[2].trim()) surveyParts.add(cols[2].trim());
            if (cols.length >= 4 && cols[3] && cols[3].trim()) items.add(cols[3].trim());
        });
        const tx = db.transaction("lists", "readwrite");
        const store = tx.objectStore("lists");
        store.clear().onsuccess = () => {
            locations.forEach(v => store.add({ type: "location", name: v }));
            sub.forEach(v => store.add({ type: "subLocation", name: v }));
            surveyParts.forEach(v => store.add({ type: "surveyPart", name: v }));
            items.forEach(v => store.add({ type: "item", name: v }));
        };
        tx.oncomplete = () => { alert("✅ リストを更新しました"); loadLists(); };
    };
    reader.readAsText(file);
}

function loadLists() {
    db.transaction("lists", "readonly").objectStore("lists").getAll().onsuccess = (e) => {
        const data = e.target.result;
        updateSelect("selLocation", data.filter(d => d.type === "location"));
        updateSelect("selSubLocation", data.filter(d => d.type === "subLocation"));
        updateSelect("selSurveyPart", data.filter(d => d.type === "surveyPart"));
        updateSelect("selItem", data.filter(d => d.type === "item"));
    };
}

function updateSelect(id, items) {
    const sel = $(id); if (!sel) return;
    sel.innerHTML = `<option value="">${sel.options[0].text}</option>`;
    items.forEach(item => {
        const opt = document.createElement("option");
        opt.value = opt.textContent = item.name;
        sel.appendChild(opt);
    });
}

// 数値・小数点のみ許可（E～Hフィールド用）
function enforceNumeric(el) {
    if (!el) return;
    el.addEventListener("input", () => {
        el.value = el.value.replace(/[^0-9.]/g, "");
        // 小数点は1つだけ許可
        const parts = el.value.split(".");
        if (parts.length > 2) el.value = parts[0] + "." + parts.slice(1).join("");
    });
}

// 3. メイン動作
window.onload = () => {
    if($("csvInput")) $("csvInput").onchange = (e) => { if (e.target.files[0]) handleCSVImport(e.target.files[0]); };

    // 数値入力制限を適用
    enforceNumeric($("inWidth"));
    enforceNumeric($("inExtension"));
    enforceNumeric($("inHeight"));
    enforceNumeric($("inAngle"));

    $("btnGeo").onclick = async () => {
        if (typeof DeviceOrientationEvent?.requestPermission === 'function') await DeviceOrientationEvent.requestPermission();
        navigator.geolocation.getCurrentPosition(p => {
            currentGeo = p;
            $("lat").textContent = p.coords.latitude.toFixed(6);
            $("lng").textContent = p.coords.longitude.toFixed(6);
        }, () => alert("GPS取得エラー"), {enableHighAccuracy:true});
        window.addEventListener('deviceorientationabsolute', (e) => {
            let a = e.webkitCompassHeading || (360 - (e.alpha || 0));
            const dirs = ["北","北北東","北東","東北東","東","東南東","南東","南南東","南","南南西","南西","西南西","西","西北西","北西","北北西"];
            currentHeading = dirs[Math.round(a / 22.5) % 16];
            if($("heading")) $("heading").textContent = currentHeading;
        }, true);
    };

    $("photoInput").onchange = (e) => { currentFile = e.target.files[0]; };

    $("btnSave").onclick = () => {
        if(!currentFile) return alert("写真を撮ってください");
        const data = {
            date: new Date().toLocaleString(),
            location: $("selLocation").value || "未設定",
            subLocation: $("selSubLocation").value || "-",
            surveyPart: ($("selSurveyPart") ? $("selSurveyPart").value : "") || "-",
            item: $("selItem").value || "未設定",
            width: ($("inWidth") ? $("inWidth").value : "") || "",
            extension: ($("inExtension") ? $("inExtension").value : "") || "",
            height: ($("inHeight") ? $("inHeight").value : "") || "",
            angle: ($("inAngle") ? $("inAngle").value : "") || "",
            memo: ($("memo").value || "").replace(/,/g, "，"),
            lat: $("lat").textContent,
            lng: $("lng").textContent,
            heading: currentHeading,
            photoBlob: currentFile
        };
        db.transaction("surveys", "readwrite").objectStore("surveys").add(data).onsuccess = () => {
            alert("💾 保存完了");
            currentFile = null;
            // 計測値フィールドをクリア
            if($("inWidth")) $("inWidth").value = "";
            if($("inExtension")) $("inExtension").value = "";
            if($("inHeight")) $("inHeight").value = "";
            if($("inAngle")) $("inAngle").value = "";
            if($("memo")) $("memo").value = "";
            renderTable();
        };
    };

    if($("btnDownloadAll")) $("btnDownloadAll").onclick = () => exportZip();

    // フィルタ変更時にテーブル再描画（3つ）
    if($("filterLocation")) $("filterLocation").onchange = () => renderTable();
    if($("filterSurveyPart")) $("filterSurveyPart").onchange = () => renderTable();
    if($("filterItem")) $("filterItem").onchange = () => renderTable();
    
    if($("btnDeleteAll")) $("btnDeleteAll").onclick = () => { 
        if(confirm("保存されている全データを消去しますか？")) {
            const tx = db.transaction("surveys", "readwrite");
            tx.objectStore("surveys").clear();
            tx.oncomplete = () => {
                alert("🗑️ データを全消去しました");
                renderTable();
            };
        }
    };
};

// 4. 履歴の表示（3フィルタ対応・列拡張）
function renderTable() {
    if(!db) return;
    db.transaction("surveys").objectStore("surveys").getAll().onsuccess = (e) => {
        const all = e.target.result.reverse();
        const list = $("list");

        // フィルタ用ドロップダウンを更新
        updateFilterOptions(all);

        // フィルタ適用
        const fLoc = $("filterLocation") ? $("filterLocation").value : "";
        const fPart = $("filterSurveyPart") ? $("filterSurveyPart").value : "";
        const fItem = $("filterItem") ? $("filterItem").value : "";
        const filtered = all.filter(r => {
            if (fLoc && r.location !== fLoc) return false;
            if (fPart && (r.surveyPart || "-") !== fPart) return false;
            if (fItem && r.item !== fItem) return false;
            return true;
        });

        let html = `<tr>
            <th style="width:16%;">地点</th>
            <th style="width:12%;">小区</th>
            <th style="width:16%;">部位</th>
            <th style="width:20%;">項目</th>
            <th style="width:12%;">GPS</th>
            <th style="width:12%;">写真</th>
        </tr>`;
        
        if (filtered.length === 0) {
            list.innerHTML = html;
            return;
        }

        filtered.forEach(r => {
            const gpsStatus = (r.lat && r.lat !== "-") ? "ok" : "-";
            html += `<tr>
                <td>${r.location || "-"}</td>
                <td>${r.subLocation || "-"}</td>
                <td>${r.surveyPart || "-"}</td>
                <td>${r.item || "-"}</td>
                <td style="color:${gpsStatus==='ok'?'#00ff00':'#ff0000'}">${gpsStatus}</td>
                <td><button onclick="vImg(${r.id})" style="background:#00bb55; color:white; border:none; padding:5px 8px; border-radius:5px;">◯</button></td>
            </tr>`;
        });
        list.innerHTML = html;
    };
}

// フィルタドロップダウンの選択肢を更新（選択状態を維持）
function updateFilterOptions(all) {
    const fLoc = $("filterLocation");
    const fPart = $("filterSurveyPart");
    const fItem = $("filterItem");

    if (fLoc) {
        const prev = fLoc.value;
        const vals = [...new Set(all.map(r => r.location).filter(v => v && v !== "未設定"))];
        fLoc.innerHTML = `<option value="">地点（A）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
    if (fPart) {
        const prev = fPart.value;
        const vals = [...new Set(all.map(r => r.surveyPart).filter(v => v && v !== "-"))];
        fPart.innerHTML = `<option value="">調査部位（C）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
    if (fItem) {
        const prev = fItem.value;
        const vals = [...new Set(all.map(r => r.item).filter(v => v && v !== "未設定"))];
        fItem.innerHTML = `<option value="">項目（D）▼</option>` + vals.map(v => `<option value="${v}"${v===prev?' selected':''}>${v}</option>`).join('');
    }
}

// 5. 写真確認＋記録情報プレビュー
window.vImg = (id) => {
    db.transaction("surveys", "readonly").objectStore("surveys").get(id).onsuccess = (e) => {
        const d = e.target.result;
        if (!d) return;
        const showPreview = (imgSrc) => {
            const esc = (v) => (v || "-").replace(/</g,"&lt;").replace(/>/g,"&gt;");
            // 計測値がある項目だけ行を生成
            let measureRows = "";
            if (d.width)     measureRows += `<tr><td class="lbl">幅・径（E）</td><td class="val">${esc(d.width)} mm</td></tr>`;
            if (d.extension) measureRows += `<tr><td class="lbl">延長（F）</td><td class="val">${esc(d.extension)} mm</td></tr>`;
            if (d.height)    measureRows += `<tr><td class="lbl">高さ（G）</td><td class="val">${esc(d.height)} mm</td></tr>`;
            if (d.angle)     measureRows += `<tr><td class="lbl">角度（H）</td><td class="val">${esc(d.angle)} 度</td></tr>`;

            const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>記録プレビュー</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;}
body{background:#000;color:#fff;font-family:sans-serif;padding:12px;padding-bottom:60px;}
.photo-wrap{width:100%;text-align:center;margin-bottom:14px;background:#111;border-radius:10px;overflow:hidden;}
.photo-wrap img{max-width:100%;max-height:50vh;object-fit:contain;display:block;margin:0 auto;}
.info-card{background:#111;border:1px solid #333;border-radius:10px;padding:14px;margin-bottom:12px;}
.info-card h2{font-size:14px;color:#aaa;margin-bottom:10px;border-bottom:1px solid #333;padding-bottom:6px;}
table.info{width:100%;border-collapse:collapse;font-size:14px;}
table.info tr{border-bottom:1px solid #222;}
table.info td{padding:8px 6px;vertical-align:top;}
table.info td.lbl{color:#7fb3d8;font-weight:bold;white-space:nowrap;width:40%;}
table.info td.val{color:#fff;word-break:break-all;}
.memo-box{background:#1a2a3a;border:1px solid #2980b9;border-radius:8px;padding:10px;color:#fff;font-size:14px;white-space:pre-wrap;word-break:break-all;min-height:32px;margin-top:6px;}
.btn-close{position:fixed;bottom:12px;left:12px;right:12px;background:#dc3545;color:#fff;border:none;padding:14px;border-radius:10px;font-size:16px;font-weight:bold;cursor:pointer;text-align:center;}
</style></head><body>
<div class="photo-wrap">${imgSrc ? `<img src="${imgSrc}">` : `<p style="padding:40px;color:#666;">写真なし</p>`}</div>
<div class="info-card">
  <h2>📋 記録データ</h2>
  <table class="info">
    <tr><td class="lbl">日時</td><td class="val">${esc(d.date)}</td></tr>
    <tr><td class="lbl">地点（A）</td><td class="val">${esc(d.location)}</td></tr>
    <tr><td class="lbl">小区分（B）</td><td class="val">${esc(d.subLocation)}</td></tr>
    <tr><td class="lbl">調査部位（C）</td><td class="val">${esc(d.surveyPart)}</td></tr>
    <tr><td class="lbl">項目（D）</td><td class="val">${esc(d.item)}</td></tr>
    ${measureRows}
    <tr><td class="lbl">緯度</td><td class="val">${esc(d.lat)}</td></tr>
    <tr><td class="lbl">経度</td><td class="val">${esc(d.lng)}</td></tr>
    <tr><td class="lbl">方位</td><td class="val">${esc(d.heading)}</td></tr>
  </table>
  ${d.memo ? `<h2 style="margin-top:12px;">📝 備考（I）</h2><div class="memo-box">${esc(d.memo)}</div>` : ""}
</div>
<button class="btn-close" onclick="window.close()">✕ 閉じる</button>
</body></html>`;

            const win = window.open("");
            if (win) win.document.write(html);
        };

        if (d.photoBlob) {
            const reader = new FileReader();
            reader.onload = (ev) => showPreview(ev.target.result);
            reader.readAsDataURL(d.photoBlob);
        } else {
            showPreview(null);
        }
    };
}

// 6. ZIP保存 (拡張CSV: A～I + GPS + 写真ファイル名)
function exportZip() {
    if (typeof JSZip === "undefined") return alert("jszip.min.jsが読み込まれていません");
    db.transaction("surveys").objectStore("surveys").getAll().onsuccess = (e) => {
        const all = e.target.result;
        if (all.length === 0) return alert("保存するデータがありません");
        const zip = new JSZip();
        
        let csv = "\ufeff日時,地点(A),小区分(B),調査部位(C),項目(D),幅・径(E),延長(F),高さ(G),角度(H),備考(I),緯度,経度,方位,写真ファイル名\n";
        
        all.forEach(r => {
            const photoFileName = r.photoBlob ? `IMG_${r.id}.jpg` : "-";
            csv += [
                r.date,
                r.location,
                r.subLocation || "-",
                r.surveyPart || "-",
                r.item,
                r.width || "",
                r.extension || "",
                r.height || "",
                r.angle || "",
                r.memo || "",
                r.lat,
                r.lng,
                r.heading,
                photoFileName
            ].join(",") + "\n";
            
            if(r.photoBlob) {
                zip.file(`photos/${photoFileName}`, r.photoBlob);
            }
        });
        
        zip.file("data.csv", csv);
        zip.generateAsync({type:"blob"}).then(b => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(b);
            a.download = "FieldLog_Data.zip";
            a.click();
        });
    };
}
