const labels = {
  zh: {
    overview: '服务器概览', total: '全部节点', online: '在线', offline: '离线', server: '节点',
    defaultGroup: '默认分组', memory: '内存', storage: '磁盘', network: '网络', receive: '下载', send: '上传',
    noServers: '暂时没有可显示的节点。', loading: '正在加载…', retry: '重试', back: '返回概览',
    current: '当前状态', lastReport: '最近上报', history: '历史趋势', range: '时间范围',
    emptyHistory: '该时间范围内暂无样本。', resources: '资源使用率', swap: '交换空间', latency: '网络延迟',
    loss: '丢包率', timeout: '超时', ct: '电信', cu: '联通', cm: '移动', diskIO: '磁盘 I/O',
    read: '读取', write: '写入', traffic: '本月流量', detail: '查看详情', transfer: '实时网速',
    bandwidth: '实时带宽', cumulativeTraffic: '累计流量', assets: '资产概览', monthlyCost: '月均费用',
    hiddenPrices: '价格未公开', missingPrices: '未设置价格', free: '免费',
    load: '负载', cores: '核', outbound: '出站', inbound: '入站', remainingTraffic: '剩余流量',
    uptime: '运行时长', expiry: '到期', price: '费用', groups: '节点分组',
  },
  'zh-TW': {
    overview: '伺服器總覽', total: '全部節點', online: '在線', offline: '離線', server: '節點',
    defaultGroup: '預設群組', memory: '記憶體', storage: '磁碟', network: '網路', receive: '下載', send: '上傳',
    noServers: '暫時沒有可顯示的節點。', loading: '載入中…', retry: '重試', back: '返回總覽',
    current: '目前狀態', lastReport: '最近回報', history: '歷史趨勢', range: '時間範圍',
    emptyHistory: '此時間範圍內暫無樣本。', resources: '資源使用率', swap: '交換空間', latency: '網路延遲',
    loss: '封包遺失率', timeout: '逾時', ct: '電信', cu: '聯通', cm: '移動', diskIO: '磁碟 I/O',
    read: '讀取', write: '寫入', traffic: '本月流量', detail: '檢視詳情', transfer: '即時網速',
    bandwidth: '即時頻寬', cumulativeTraffic: '累計流量', assets: '資產概覽', monthlyCost: '月均費用',
    hiddenPrices: '價格未公開', missingPrices: '未設定價格', free: '免費',
    load: '負載', cores: '核心', outbound: '出站', inbound: '入站', remainingTraffic: '剩餘流量',
    uptime: '運行時間', expiry: '到期', price: '費用', groups: '節點群組',
  },
  en: {
    overview: 'Server overview', total: 'All servers', online: 'Online', offline: 'Offline', server: 'Server',
    defaultGroup: 'Default group', memory: 'Memory', storage: 'Disk', network: 'Network', receive: 'Download', send: 'Upload',
    noServers: 'No servers to display yet.', loading: 'Loading…', retry: 'Retry', back: 'Back to overview',
    current: 'Current status', lastReport: 'Last report', history: 'History', range: 'Time range',
    emptyHistory: 'No samples in this time range.', resources: 'Resource usage', swap: 'Swap', latency: 'Latency',
    loss: 'Packet loss', timeout: 'Timeout', ct: 'Telecom', cu: 'Unicom', cm: 'Mobile', diskIO: 'Disk I/O',
    read: 'Read', write: 'Write', traffic: 'Monthly traffic', detail: 'View details', transfer: 'Transfer rates',
    bandwidth: 'Live bandwidth', cumulativeTraffic: 'Total traffic', assets: 'Assets', monthlyCost: 'Monthly cost',
    hiddenPrices: 'Prices are private', missingPrices: 'No prices set', free: 'Free',
    load: 'Load', cores: 'cores', outbound: 'Outbound', inbound: 'Inbound', remainingTraffic: 'Traffic remaining',
    uptime: 'Uptime', expiry: 'Expires', price: 'Cost', groups: 'Server groups',
  },
  ja: {
    overview: 'サーバー概要', total: '全サーバー', online: 'オンライン', offline: 'オフライン', server: 'サーバー',
    defaultGroup: '既定のグループ', memory: 'メモリ', storage: 'ディスク', network: 'ネットワーク', receive: '受信', send: '送信',
    noServers: '表示するサーバーはまだありません。', loading: '読み込み中…', retry: '再試行', back: '概要に戻る',
    current: '現在の状況', lastReport: '最終報告', history: '履歴', range: '期間',
    emptyHistory: 'この期間のデータはありません。', resources: 'リソース使用率', swap: 'スワップ', latency: '遅延',
    loss: 'パケット損失', timeout: 'タイムアウト', ct: '電信', cu: '聯通', cm: '移動', diskIO: 'ディスク I/O',
    read: '読み取り', write: '書き込み', traffic: '今月の通信量', detail: '詳細を見る', transfer: '転送速度',
    bandwidth: 'リアルタイム帯域幅', cumulativeTraffic: '累計通信量', assets: '資産概要', monthlyCost: '月額換算',
    hiddenPrices: '料金は非公開', missingPrices: '料金未設定', free: '無料',
    load: '負荷', cores: 'コア', outbound: '送信量', inbound: '受信量', remainingTraffic: '残り通信量',
    uptime: '稼働時間', expiry: '有効期限', price: '料金', groups: 'サーバーグループ',
  },
  fr: {
    overview: 'Vue des serveurs', total: 'Tous les serveurs', online: 'En ligne', offline: 'Hors ligne', server: 'Serveur',
    defaultGroup: 'Groupe par défaut', memory: 'Mémoire', storage: 'Disque', network: 'Réseau', receive: 'Réception', send: 'Envoi',
    noServers: 'Aucun serveur à afficher pour le moment.', loading: 'Chargement…', retry: 'Réessayer', back: 'Retour à la vue d’ensemble',
    current: 'État actuel', lastReport: 'Dernier relevé', history: 'Historique', range: 'Période',
    emptyHistory: 'Aucun relevé sur cette période.', resources: 'Utilisation des ressources', swap: 'Swap', latency: 'Latence',
    loss: 'Perte de paquets', timeout: 'Délai dépassé', ct: 'Telecom', cu: 'Unicom', cm: 'Mobile', diskIO: 'E/S disque',
    read: 'Lecture', write: 'Écriture', traffic: 'Trafic mensuel', detail: 'Voir les détails', transfer: 'Débits réseau',
    bandwidth: 'Débit en direct', cumulativeTraffic: 'Trafic total', assets: 'Parc serveur', monthlyCost: 'Coût mensuel',
    hiddenPrices: 'Tarifs privés', missingPrices: 'Aucun tarif défini', free: 'Gratuit',
    load: 'Charge', cores: 'cœurs', outbound: 'Sortant', inbound: 'Entrant', remainingTraffic: 'Trafic restant',
    uptime: 'Disponibilité', expiry: 'Expiration', price: 'Coût', groups: 'Groupes de serveurs',
  },
  es: {
    overview: 'Resumen de servidores', total: 'Todos los servidores', online: 'En línea', offline: 'Sin conexión', server: 'Servidor',
    defaultGroup: 'Grupo predeterminado', memory: 'Memoria', storage: 'Disco', network: 'Red', receive: 'Descarga', send: 'Subida',
    noServers: 'Todavía no hay servidores para mostrar.', loading: 'Cargando…', retry: 'Reintentar', back: 'Volver al resumen',
    current: 'Estado actual', lastReport: 'Último informe', history: 'Historial', range: 'Intervalo',
    emptyHistory: 'No hay muestras en este intervalo.', resources: 'Uso de recursos', swap: 'Intercambio', latency: 'Latencia',
    loss: 'Pérdida de paquetes', timeout: 'Tiempo agotado', ct: 'Telecom', cu: 'Unicom', cm: 'Mobile', diskIO: 'E/S de disco',
    read: 'Lectura', write: 'Escritura', traffic: 'Tráfico mensual', detail: 'Ver detalles', transfer: 'Velocidades de transferencia',
    bandwidth: 'Ancho de banda', cumulativeTraffic: 'Tráfico total', assets: 'Activos', monthlyCost: 'Coste mensual',
    hiddenPrices: 'Precios privados', missingPrices: 'Precios sin configurar', free: 'Gratis',
    load: 'Carga', cores: 'núcleos', outbound: 'Saliente', inbound: 'Entrante', remainingTraffic: 'Tráfico restante',
    uptime: 'Tiempo activo', expiry: 'Vence', price: 'Coste', groups: 'Grupos de servidores',
  },
  id: {
    overview: 'Ikhtisar server', total: 'Semua server', online: 'Daring', offline: 'Luring', server: 'Server',
    defaultGroup: 'Grup bawaan', memory: 'Memori', storage: 'Disk', network: 'Jaringan', receive: 'Unduh', send: 'Unggah',
    noServers: 'Belum ada server untuk ditampilkan.', loading: 'Memuat…', retry: 'Coba lagi', back: 'Kembali ke ikhtisar',
    current: 'Status saat ini', lastReport: 'Laporan terakhir', history: 'Riwayat', range: 'Rentang waktu',
    emptyHistory: 'Tidak ada sampel dalam rentang ini.', resources: 'Penggunaan sumber daya', swap: 'Swap', latency: 'Latensi',
    loss: 'Kehilangan paket', timeout: 'Waktu habis', ct: 'Telecom', cu: 'Unicom', cm: 'Mobile', diskIO: 'I/O disk',
    read: 'Baca', write: 'Tulis', traffic: 'Trafik bulanan', detail: 'Lihat detail', transfer: 'Kecepatan transfer',
    bandwidth: 'Bandwidth saat ini', cumulativeTraffic: 'Total trafik', assets: 'Ringkasan aset', monthlyCost: 'Biaya bulanan',
    hiddenPrices: 'Harga bersifat privat', missingPrices: 'Harga belum diatur', free: 'Gratis',
    load: 'Beban', cores: 'inti', outbound: 'Keluar', inbound: 'Masuk', remainingTraffic: 'Sisa trafik',
    uptime: 'Waktu aktif', expiry: 'Kedaluwarsa', price: 'Biaya', groups: 'Grup server',
  },
}

export const viewLabels = locale => labels[locale] || labels.en

export function periodLabel(hours, locale) {
  let value = hours
  let unit = 'hour'
  if (hours < 1) {
    value = Math.round(hours * 60)
    unit = 'minute'
  } else if (hours >= 24) {
    value = hours / 24
    unit = 'day'
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
}
