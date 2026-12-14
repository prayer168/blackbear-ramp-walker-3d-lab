# 黑熊老師自走玩具 3D 拆解組裝與斜坡物理探究實驗室（GitHub Pages 部署版）

整合 Blender 5.3 原創 4 款多件 `.glb` 自走玩具模型（`P01` 紙模臺灣黑熊、`W01` 木製自走鳥、`M01` 橫桿配重機器人、`L01` 雷切恐龍，共 40 件具永久編號 `BB-*-Pnnn` 之獨立零件）與剛體斜坡動力學探究模擬器。

## 核心功能
1. **3D 機構拆解與組裝工坊**：四款模型切換、0%–100% 無段爆炸圖、外觀 SKIN／X-Ray 透視切換、3D 零件點選檢視永久編號與尺寸、互動分步驟組裝挑戰。
2. **斜坡物理科學探究實驗室**：可自由調整斜坡角度 $\theta$（0°–25°）、接觸面摩擦係數 $\mu$（0.05–0.75）、重心前後偏移 $\Delta x$ 與高度偏移 $\Delta z$，即時顯示發光重心球、重力垂直投影線、支撐區間與受力箭頭（$mg$ / $N$ / $f$），完整重現 5 種物理反應（靜止不動、穩定交替自走、打滑跌落、前傾翻倒、向後仰倒），並提供即時「角度 × 摩擦力」相圖與 CSV 實驗紀錄匯出。

## 部署至 GitHub Pages（二擇一）
- **方式 A（最簡單，免 Build）**：將本資料夾上傳至 GitHub Repo，於 **Settings → Pages → Source** 選擇 `Deploy from a branch`，Branch 選 `main`、資料夾選 **`/docs`** 即可上線（已內建 `.nojekyll` 與相對路徑 `base: './'`）。
- **方式 B（GitHub Actions 自動建置）**：本專案已內含 `.github/workflows/deploy-pages.yml`，於 **Settings → Pages → Source** 選擇 `GitHub Actions`，每次推送 `main` 即自動 `npm run build` 並發布 `dist/`。

## 本機開發指令
```bash
npm install
npm run dev      # 本機開發預覽
npm run build    # 產出 dist/ 靜態部署檔
```

> 教學模擬聲明：本系統以名義幾何（`UNTESTED_CANDIDATE`）與剛體斜坡動力學模型計算，實際步行表現仍須以實體試作量測為準。
