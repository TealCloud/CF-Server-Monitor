const english = {
  menu: 'Site navigation', overview: 'Overview', admin: 'Admin dashboard',
  switchTheme: 'Switch theme', blogHome: 'Back to the blog',
  dark: 'Switch to dark theme', light: 'Switch to light theme', retry: 'Try again', continue: 'Resume live updates',
  reconnecting: 'Reconnecting to live updates…', offline: 'Live updates are disconnected.', timeout: 'Live updates are paused after reaching the session limit.',
  missing: 'Page not found', unavailable: 'Unable to load the monitor', auth: 'Sign in to view this monitor',
  verification: 'Security verification', verify: 'Complete the check to open the monitor.', checking: 'Verifying…',
  challengeError: 'Verification could not be completed. Try again.', skip: 'Skip to content',
}

const chinese = {
  menu: '站点导航', overview: '概览', admin: '管理后台',
  switchTheme: '切换主题', blogHome: '返回主站',
  dark: '切换到夜间主题', light: '切换到日间主题', retry: '重试', continue: '继续实时更新',
  reconnecting: '正在重新连接实时更新…', offline: '实时连接已断开。', timeout: '实时连接达到时限，已暂停更新。',
  missing: '页面未找到', unavailable: '无法加载探针', auth: '登录后查看探针',
  verification: '访问验证', verify: '完成验证后即可查看探针。', checking: '正在验证…',
  challengeError: '验证未完成，请重试。', skip: '跳到正文',
}

const traditional = {
  menu: '網站導覽', overview: '總覽', admin: '管理後台',
  switchTheme: '切換主題', blogHome: '返回主站',
  dark: '切換到夜間主題', light: '切換到日間主題', retry: '重試', continue: '繼續即時更新',
  reconnecting: '正在重新連線…', offline: '即時連線已中斷。', timeout: '即時連線達到時限，已暫停更新。',
  missing: '找不到頁面', unavailable: '無法載入探針', auth: '登入後查看探針',
  verification: '存取驗證', verify: '完成驗證後即可查看探針。', checking: '正在驗證…',
  challengeError: '驗證未完成，請重試。', skip: '跳至主要內容',
}

const japanese = {
  menu: 'ナビゲーション', overview: '概要', admin: '管理画面',
  switchTheme: 'テーマを切り替え', blogHome: 'ブログに戻る',
  dark: 'ダークテーマに切り替え', light: 'ライトテーマに切り替え', retry: '再試行', continue: 'リアルタイム更新を再開',
  reconnecting: '再接続しています…', offline: 'リアルタイム接続が切断されました。', timeout: '接続時間の上限に達したため更新を一時停止しました。',
  missing: 'ページが見つかりません', unavailable: 'モニターを読み込めません', auth: 'ログインしてモニターを表示',
  verification: 'アクセスの確認', verify: '確認が完了するとモニターを表示できます。', checking: '確認中…',
  challengeError: '確認できませんでした。再試行してください。', skip: 'メインコンテンツへ移動',
}

const french = {
  menu: 'Navigation du site', overview: 'Vue d’ensemble', admin: 'Administration',
  switchTheme: 'Changer de thème', blogHome: 'Retour au blog',
  dark: 'Activer le thème sombre', light: 'Activer le thème clair', retry: 'Réessayer', continue: 'Reprendre le suivi en direct',
  reconnecting: 'Reconnexion au suivi en direct…', offline: 'Le suivi en direct est déconnecté.', timeout: 'Le suivi est en pause car la durée de session est atteinte.',
  missing: 'Page introuvable', unavailable: 'Le moniteur n’a pas pu se charger', auth: 'Connectez-vous pour voir le moniteur',
  verification: 'Vérification de sécurité', verify: 'Terminez la vérification pour accéder au moniteur.', checking: 'Vérification…',
  challengeError: 'La vérification a échoué. Réessayez.', skip: 'Accéder au contenu',
}

const spanish = {
  menu: 'Navegación del sitio', overview: 'Vista general', admin: 'Administración',
  switchTheme: 'Cambiar tema', blogHome: 'Volver al blog',
  dark: 'Activar el tema oscuro', light: 'Activar el tema claro', retry: 'Reintentar', continue: 'Reanudar las actualizaciones en directo',
  reconnecting: 'Reconectando las actualizaciones en directo…', offline: 'La conexión en directo se ha interrumpido.', timeout: 'Las actualizaciones se han pausado al alcanzar el límite de sesión.',
  missing: 'Página no encontrada', unavailable: 'No se pudo cargar el monitor', auth: 'Inicia sesión para ver el monitor',
  verification: 'Verificación de seguridad', verify: 'Completa la verificación para acceder al monitor.', checking: 'Verificando…',
  challengeError: 'No se pudo completar la verificación. Vuelve a intentarlo.', skip: 'Ir al contenido',
}

const indonesian = {
  menu: 'Navigasi situs', overview: 'Ikhtisar', admin: 'Panel admin',
  switchTheme: 'Ganti tema', blogHome: 'Kembali ke blog',
  dark: 'Beralih ke tema gelap', light: 'Beralih ke tema terang', retry: 'Coba lagi', continue: 'Lanjutkan pembaruan langsung',
  reconnecting: 'Menyambungkan kembali pembaruan langsung…', offline: 'Koneksi langsung terputus.', timeout: 'Pembaruan dijeda karena batas waktu sesi tercapai.',
  missing: 'Halaman tidak ditemukan', unavailable: 'Monitor tidak dapat dimuat', auth: 'Masuk untuk melihat monitor',
  verification: 'Verifikasi keamanan', verify: 'Selesaikan verifikasi untuk membuka monitor.', checking: 'Memverifikasi…',
  challengeError: 'Verifikasi gagal. Silakan coba lagi.', skip: 'Langsung ke konten',
}

const labels = { en: english, zh: chinese, 'zh-TW': traditional, ja: japanese, fr: french, es: spanish, id: indonesian }

export function shellLabels(locale) {
  return labels[locale] ?? english
}
