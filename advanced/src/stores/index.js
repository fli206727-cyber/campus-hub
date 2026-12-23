/**
 * stores/index.js — Vue 版统一数据层
 * 4 个 Pinia Store：useDataStore / useUserStore / useWalletStore / useUiStore
 * 所有 localStorage 键名使用 campus-vue-* 命名空间，与原生版 campusHub.* 完全隔离。
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { router } from '../router'
import * as api from '../api'

/* ============================== 种子数据 ============================== */

const IMG = {
  library: 'https://images.unsplash.com/photo-1507842217343-583bb7270b66?w=800&q=80',
  books: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?w=800&q=80',
  book: 'https://images.unsplash.com/photo-1544947950-fa07a98d237f?w=800&q=80',
  study: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=800&q=80',
  desk: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=800&q=80',
  campus: 'https://images.unsplash.com/photo-1562774053-701939374585?w=800&q=80',
  walkway: 'https://images.unsplash.com/photo-1472289065668-ce650ac443d2?w=800&q=80',
  autumn: 'https://images.unsplash.com/photo-1502082553048-f009c37129b9?w=800&q=80',
  students: 'https://images.unsplash.com/photo-1523240795612-9a054b0db644?w=800&q=80',
  classroom: 'https://images.unsplash.com/photo-1524178232363-1fb2b075b655?w=800&q=80',
  card: 'https://images.unsplash.com/photo-1575629599195-85f3cbdc5a3d?w=800&q=80',
  phone: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=800&q=80',
  laptop: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?w=800&q=80',
  headphones: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80',
  camera: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&q=80',
  watch: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&q=80',
  bag: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&q=80',
  keys: 'https://images.unsplash.com/photo-1582719471384-894fbb16e074?w=800&q=80',
  umbrella: 'https://images.unsplash.com/photo-1520549238042-1784e24bb6da?w=800&q=80',
  bottle: 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?w=800&q=80',
  glasses: 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?w=800&q=80',
  scarf: 'https://images.unsplash.com/photo-1520903920243-00d872a2d1c9?w=800&q=80',
  parcel: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&q=80',
  coffee: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=800&q=80',
  food: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=800&q=80',
  print: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=800&q=80',
  bike: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=800&q=80',
  plant: 'https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=800&q=80',
  lamp: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&q=80',
  shoes: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?w=800&q=80',
  notebook: 'https://images.unsplash.com/photo-1506784983877-45594efa4cbe?w=800&q=80',
  exam: 'https://images.unsplash.com/photo-1427504494785-3a9ca7044f45?w=800&q=80'
}

const IMAGE_NAMES = {
  library: '图书馆', books: '书籍', book: '书本', study: '自习', desk: '书桌',
  campus: '校园', walkway: '校道', autumn: '秋日', students: '同学', classroom: '教室',
  card: '一卡通', phone: '手机', laptop: '笔记本电脑', headphones: '耳机', camera: '相机',
  watch: '手表', bag: '背包', keys: '钥匙', umbrella: '雨伞', bottle: '水杯',
  glasses: '眼镜', scarf: '围巾', parcel: '快递', coffee: '咖啡', food: '美食',
  print: '打印', bike: '自行车', plant: '绿植', lamp: '台灯', shoes: '运动鞋',
  notebook: '笔记本', exam: '试卷'
}

const PLACES = [
  '专科快递站', '本科快递站',
  'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8',
  'B1', 'B2', 'B3', 'B4', 'B9', 'D1',
  '一教', '二教', '三教', '四教', '五教', '六教', '八教', '十教',
  '图书馆三楼自习室', '图书馆四楼自习室', '图书馆一楼服务台',
  '四教小书吧', '六教小书吧', '四教小超市', '学校超市', '文具店', 'C1楼下打印店',
  '一饭', '二饭', '商业街', '乐活小镇', '操场', '教务处', '校园主干道'
]

const CATEGORIES = {
  lost: ['证件卡类', '电子设备', '生活用品'],
  errand: ['取快递', '代买代购', '代办服务'],
  idle: ['教材书籍', '数码电子', '生活好物']
}

const STATUSES = {
  lost: ['待认领', '认领中', '已归还'],
  errand: ['待接单', '进行中', '已完成', '已取消'],
  idle: ['在售', '已售', '已下架']
}

const SEED_LOST = [
  { id: 'L01', kind: '拾物', category: '证件卡类', title: '图书馆自习室捡到一卡通', desc: '在图书馆三楼自习室靠窗的座位上捡到一张校园一卡通，卡面贴着一小片银杏叶贴纸，姓名似为「周同学」。已在一楼服务台登记，请描述贴纸细节认领。', place: '图书馆三楼自习室', date: 0, image: IMG.card, tags: ['一卡通', '有贴纸'], status: '待认领', reward: 80, owner: '管理员·许老师', question: '卡片背面贴纸是什么图案？', answer: '银杏叶' },
  { id: 'L02', kind: '寻物', category: '证件卡类', title: '找回借书证与饭卡夹', desc: '昨天傍晚在校园主干道骑车时丢失一个浅棕色卡夹，内有借书证与饭卡，卡夹角上有手写的小字「慢慢来」。愿以积分答谢。', place: '校园主干道', date: 1, image: IMG.bag, tags: ['卡夹', '浅棕色'], status: '认领中', reward: 120, owner: '林知夏', question: '卡夹上的手写小字写了什么？', answer: '慢慢来' },
  { id: 'L03', kind: '拾物', category: '证件卡类', title: '二饭门口的银行卡与身份证', desc: '午饭高峰后在二饭门口台阶处拾到一个透明卡包，内有身份证和两张银行卡。证件姓名为「吴某某」，请携带学生证核对后领取。', place: '二饭 门口台阶', date: 0, image: IMG.card, tags: ['身份证', '卡包'], status: '待认领', reward: 60, owner: '管理员·值班同学', question: '卡包是什么颜色？', answer: '透明' },
  { id: 'L04', kind: '寻物', category: '证件卡类', title: '寻找学生证（封面有折痕）', desc: '上周五在教务处办理手续后不慎遗失学生证，封面右下角有一道明显折痕，内页夹着一片干枯的桂花。', place: '教务处 一楼走廊', date: 3, image: IMG.notebook, tags: ['学生证', '桂花书签'], status: '已归还', reward: 100, owner: '陈屿', question: '证内夹了什么植物？', answer: '桂花' },
  { id: 'L05', kind: '拾物', category: '证件卡类', title: '操场看台下的宿舍门卡', desc: '夜跑结束后在操场东侧看台第三排捡到一张宿舍门禁卡，挂着蓝色小熊挂件。失主可到体育器材室领取。', place: '操场 东侧看台', date: 2, image: IMG.keys, tags: ['门禁卡', '蓝色挂件'], status: '待认领', reward: 50, owner: '体育部·同学', question: '门卡挂件是什么颜色？', answer: '蓝色' },
  { id: 'L06', kind: '拾物', category: '电子设备', title: '图书馆自习室捡到蓝牙耳机一只', desc: '在图书馆四楼自习室靠墙第三排捡到右耳蓝牙耳机一只，雾白色，耳塞上贴有小星星贴纸。配对名称似为「Summer」。', place: '图书馆四楼自习室', date: 0, image: IMG.headphones, tags: ['耳机', '雾白色'], status: '待认领', reward: 150, owner: '苏晚', question: '耳机上贴了什么贴纸？', answer: '小星星' },
  { id: 'L07', kind: '寻物', category: '电子设备', title: '寻找黑色双肩包（内有电脑）', desc: '周三下午在 C7 宿舍楼下的长椅遗失黑色双肩包，内有银色笔记本电脑和一本《新媒体概论》，包侧有灰色兵马俑挂饰。', place: 'C7 宿舍楼下长椅', date: 2, image: IMG.bag, tags: ['双肩包', '电脑'], status: '认领中', reward: 300, owner: '李婕', question: '包侧挂饰是什么？', answer: '兵马俑' },
  { id: 'L08', kind: '拾物', category: '电子设备', title: '校园主干道旁拾到充电宝', desc: '在校园主干道旁的长椅缝隙里发现一个米白色充电宝，侧面用记号笔写着「小满」，还有约 60% 电量。', place: '校园主干道', date: 1, image: IMG.laptop, tags: ['充电宝', '有名字'], status: '待认领', reward: 70, owner: '值班同学', question: '充电宝上写了什么名字？', answer: '小满' },
  { id: 'L09', kind: '寻物', category: '电子设备', title: '寻找银色机械键盘', desc: '上周在四教小书吧用完的银色 87 键机械键盘被人误拿，键盘左上角贴着一枚手绘的小猫贴纸，键帽是 Milky White。', place: '四教小书吧 靠窗工位', date: 4, image: IMG.desk, tags: ['键盘', '手绘贴纸'], status: '已归还', reward: 180, owner: '何清和', question: '键盘上贴纸图案是什么？', answer: '小猫' },
  { id: 'L10', kind: '拾物', category: '电子设备', title: '三教拾到智能手表', desc: '在三教阶梯教室最后一排拾到一块深色运动手表，表带上有细密的编织纹，屏幕保护膜有一道裂痕。', place: '三教 阶梯教室', date: 1, image: IMG.watch, tags: ['手表', '表膜破损'], status: '待认领', reward: 200, owner: '管理员·值班同学', question: '屏幕保护膜有什么特征？', answer: '有裂痕' },
  { id: 'L11', kind: '拾物', category: '生活用品', title: '雨伞落在二饭靠窗座位', desc: '一把藏青色长柄伞遗忘在二饭靠窗座位下，伞柄绑着一段红绳。雨天路滑，请失主尽快认领。', place: '二饭 靠窗区', date: 0, image: IMG.umbrella, tags: ['雨伞', '红绳'], status: '待认领', reward: 40, owner: '食堂阿姨·张姐', question: '伞柄上绑了什么？', answer: '红绳' },
  { id: 'L12', kind: '寻物', category: '生活用品', title: '遗失保温杯（刻有名字缩写）', desc: '在操场边的储物柜旁丢失一只墨绿色保温杯，杯底刻着「LJX」三个字母，杯盖有一处小凹痕。', place: '操场 更衣室外', date: 1, image: IMG.bottle, tags: ['保温杯', '墨绿色'], status: '已归还', reward: 70, owner: '李婕', question: '杯底刻了哪三个字母？', answer: 'LJX' },
  { id: 'L13', kind: '拾物', category: '生活用品', title: '图书馆门口的长柄伞', desc: '在图书馆正门伞架上多出一把墨绿色长柄伞，伞柄系着一枚木质校徽吊牌，无人认领已两天。', place: '图书馆 正门伞架', date: 2, image: IMG.umbrella, tags: ['雨伞', '深绿'], status: '待认领', reward: 40, owner: '图书馆·志愿者', question: '伞柄挂了什么挂件？', answer: '校牌' },
  { id: 'L15', kind: '拾物', category: '生活用品', title: '失物招领：一副细框眼镜', desc: '在一饭靠近图书角的座位拾到一副银色细框眼镜，镜腿内侧刻有姓名缩写「LY」，镜片为防蓝光浅黄。', place: '一饭 靠窗区', date: 1, image: IMG.glasses, tags: ['眼镜', '防蓝光'], status: '待认领', reward: 70, owner: '食堂·阿姨', question: '镜片是什么颜色？', answer: '浅黄' },
  { id: 'L16', kind: '拾物', category: '生活用品', title: '晾衣场捡到米色围巾', desc: '在 C7 宿舍区晾衣场捡到一条米色羊毛围巾，边缘有小小的流苏，闻起来有淡淡的洗衣液味道。已挂在宿管阿姨处。', place: 'C7 宿舍区 晾衣场', date: 2, image: IMG.scarf, tags: ['围巾', '米色'], status: '待认领', reward: 60, owner: '宿管·张阿姨', question: '围巾边缘有什么装饰？', answer: '流苏' }
]

const SEED_ERRANDS = [
  { id: 'E01', title: '本科快递站代取三件快递', desc: '三个包裹都在本科快递站 A 区，分别是书本、衣服和一个小箱子。我在四教上课走不开，麻烦送到 C7 宿舍门口即可。', category: '取快递', place: '本科快递站 → C7 宿舍 · 送上门', reward: 60, deadlineHours: 4, image: IMG.parcel, tags: ['代取', '三件'], status: '待接单', owner: '陈屿', credit: 4.8 },
  { id: 'E02', title: '帮取专科快递站的大件行李箱', desc: '一个 24 寸行李箱刚到专科快递站，比较重。我在 C7 宿舍 5 楼，没有电梯，希望有人能帮忙取回并送上楼。', category: '取快递', place: '专科快递站 → C7 宿舍 · 送上门', reward: 120, deadlineHours: 8, image: IMG.bag, tags: ['大件', '需搬楼'], status: '待接单', owner: '周叙白', credit: 4.6 },
  { id: 'E03', title: '代取本科快递站的小包裹', desc: '小包裹到本科快递站了，取件码已备好。是一个小纸盒，不重。麻烦送到 C2 宿舍门口就行。', category: '取快递', place: '本科快递站 → C2 宿舍 · 送上门', reward: 40, deadlineHours: 3, image: IMG.parcel, tags: ['小件', '送上门'], status: '进行中', owner: '苏晚', credit: 4.9 },
  { id: 'E04', title: '帮舍友取两份到付快递', desc: '两个到付件，费用我先转给你。本科快递站中午人多，希望 12 点前能取回来，送到 C3 宿舍门口。', category: '取快递', place: '本科快递站 → C3 宿舍 · 送上门', reward: 55, deadlineHours: 2, image: IMG.parcel, tags: ['到付', '中午前'], status: '待接单', owner: '林知夏', credit: 4.7 },
  { id: 'E05', title: '晚课时代取一份生鲜', desc: '冷链包裹到专科快递站了，怕放久了不新鲜。我七点才下课，希望六点前帮忙取回放到 C5 宿舍门口。', category: '取快递', place: '专科快递站 → C5 宿舍 · 送上门', reward: 70, deadlineHours: 6, image: IMG.food, tags: ['冷链', '生鲜'], status: '已完成', owner: '何清和', credit: 5.0 },
  { id: 'E06', title: '代买一杯热拿铁去四教', desc: '在四教上课走不开，想喝一杯热拿铁，少糖燕麦奶。商业街那家咖啡店就行，送到四教小书吧。', category: '代买代购', place: '商业街 → 四教小书吧', reward: 45, deadlineHours: 1, image: IMG.coffee, tags: ['咖啡', '燕麦奶'], status: '待接单', owner: '李婕', credit: 4.9 },
  { id: 'E07', title: '帮忙代买两份二饭午餐', desc: '开会到十二点半，帮我和同事带两份二饭的三件套，一份不要香菜。到窗口报「林同学」即可。', category: '代买代购', place: '二饭', reward: 50, deadlineHours: 2, image: IMG.food, tags: ['午餐', '不要香菜'], status: '待接单', owner: '林知夏', credit: 4.7 },
  { id: 'E08', title: '代买 0.5 黑色中性笔一盒', desc: '明天要考试，突然发现笔不够用。麻烦帮忙在学校文具店买一盒 0.5 黑色中性笔，送到一教。', category: '代买代购', place: '文具店 → 一教', reward: 35, deadlineHours: 5, image: IMG.notebook, tags: ['文具', '考试'], status: '待接单', owner: '许清越', credit: 4.5 },
  { id: 'E09', title: '代买感冒药与温水', desc: '宿舍同学生病，需要一盒感冒灵和一壶温水。商业街药房就有，送到 C4 宿舍门口即可。', category: '代买代购', place: '商业街药房 → C4 宿舍 · 送上门', reward: 65, deadlineHours: 3, image: IMG.bottle, tags: ['药品', '急'], status: '进行中', owner: '周叙白', credit: 4.6 },
  { id: 'E10', title: '代买早餐豆浆油条', desc: '早八有课，希望有人能在 7:40 前帮忙带一份豆浆油条到二教门口，钱先转给你。', category: '代买代购', place: '一饭 → 二教', reward: 30, deadlineHours: 10, image: IMG.food, tags: ['早餐', '早八'], status: '已完成', owner: '李婕', credit: 4.9 },
  { id: 'E11', title: '帮忙打印并装订课程论文', desc: '一份 28 页的课程论文，需要单面打印、左上角订两个订书钉。文档已发到群文件，打印店在 C1 楼下。', category: '代办服务', place: 'C1楼下打印店 → 四教', reward: 80, deadlineHours: 7, image: IMG.print, tags: ['打印', '装订'], status: '待接单', owner: '陈屿', credit: 4.8 },
  { id: 'E12', title: '代还图书馆三本书', desc: '三本书到期了，我在实训周不在校。书已放在 C8 宿舍门口袋子里，帮忙还到图书馆一楼服务台即可。', category: '代办服务', place: 'C8 宿舍 → 图书馆一楼服务台', reward: 55, deadlineHours: 12, image: IMG.books, tags: ['还书', '三本'], status: '待接单', owner: '苏晚', credit: 4.9 },
  { id: 'E13', title: '陪签到一次社团例会', desc: '社团例会点名，我临时有事。希望能找一位同学帮忙到场签到，说明情况即可，不耽误会议。', category: '代办服务', place: '四教 302', reward: 45, deadlineHours: 4, image: IMG.classroom, tags: ['签到', '例会'], status: '已完成', owner: '许清越', credit: 4.5 },
  { id: 'E14', title: '代交一份报名表到教务处', desc: '创新创业比赛的纸质报名表，需要今天下班前交到教务处 203。表格已装进信封，在 C2 宿舍门口取。', category: '代办服务', place: 'C2 宿舍 → 教务处', reward: 60, deadlineHours: 5, image: IMG.exam, tags: ['报名表', '今日截止'], status: '待接单', owner: '何清和', credit: 5.0 },
  { id: 'E15', title: '帮忙搬一箱书到商业街旧书摊', desc: '毕业季整理出两箱旧教材，需要帮忙从 C6 宿舍搬到商业街的旧书摊位。箱子有点沉，最好两个人。', category: '代办服务', place: 'C6 宿舍 → 商业街', reward: 100, deadlineHours: 24, image: IMG.books, tags: ['搬运', '毕业季'], status: '已取消', owner: '周叙白', credit: 4.6 }
]

const SEED_IDLE = [
  { id: 'I01', title: '《数据结构》教材 + 笔记', desc: '大二上用的教材，书页干净，前两章有手写笔记和荧光笔标注，期末复习划的重点都保留了。适合下一届学弟学妹。', category: '教材书籍', price: 28, image: IMG.book, tags: ['九成新', '含笔记'], status: '在售', owner: '陈屿', place: 'C7 宿舍', deduct: 0.5, credit: 4.8 },
  { id: 'I02', title: '《高等数学》上下册套装', desc: '两册一起出，封面稍有磨损，内页无涂写。附赠一套自己整理的公式速记卡。', category: '教材书籍', price: 35, image: IMG.books, tags: ['套装', '赠品'], status: '在售', owner: '苏晚', place: '图书馆三楼自习室', deduct: 0.5, credit: 4.9 },
  { id: 'I03', title: '英语四级真题集（未拆封）', desc: '去年买的真题集，只做了两套，答案册全新。适合本学期备考的同学，可小刀。', category: '教材书籍', price: 20, image: IMG.exam, tags: ['近全新', '可小刀'], status: '已售', owner: '林知夏', place: 'C3 宿舍', deduct: 0.5, credit: 4.7 },
  { id: 'I04', title: '《设计心理学》精装版', desc: '课程指定用书，精装收藏版，纸张厚实。因为已经读完且做了电子笔记，想让它去下一位读者手上。', category: '教材书籍', price: 42, image: IMG.book, tags: ['精装', '收藏版'], status: '在售', owner: '李婕', place: '四教小书吧', deduct: 0.6, credit: 4.9 },
  { id: 'I05', title: '手账本与复古贴纸一整套', desc: '一本未用完的空白手账本，配 4 张复古植物贴纸和两支彩色针管笔，适合记录校园四季。', category: '教材书籍', price: 25, image: IMG.notebook, tags: ['手账', '贴纸'], status: '在售', owner: '何清和', place: 'C5 宿舍', deduct: 0.5, credit: 5.0 },
  { id: 'I06', title: 'iPad 第九代 64G 含保护套', desc: '上课记笔记用的平板，屏幕无划痕，电池健康良好。带原装充电线和一只磨砂保护套，已退出本人账号。', category: '数码电子', price: 1180, image: IMG.laptop, tags: ['九成新', '含配件'], status: '在售', owner: '周叙白', place: 'C8 宿舍', deduct: 0.3, credit: 4.6 },
  { id: 'I07', title: '索尼 WH-1000XM4 耳机', desc: '自习和通勤都在用，降噪效果很好。耳罩有轻微使用痕迹，附收纳盒和音频线。因换了新耳机出掉。', category: '数码电子', price: 760, image: IMG.headphones, tags: ['降噪', '收纳盒'], status: '在售', owner: '许清越', place: '图书馆四楼自习室', deduct: 0.3, credit: 4.5 },
  { id: 'I08', title: '机械键盘 87 键 白月光轴', desc: '自己组的第一把机械键盘，手感清脆。键帽换成奶白色，附一根编织数据线，适合喜欢安静码字的同学。', category: '数码电子', price: 210, image: IMG.desk, tags: ['自制', '奶白键帽'], status: '已下架', owner: '李婕', place: '四教小书吧', deduct: 0.5, credit: 4.9 },
  { id: 'I09', title: '富士拍立得相机 + 相纸', desc: '班级活动拍合影用的拍立得，成片很有校园的味道。附一盒未拆封相纸，机身有小小磕碰不影响使用。', category: '数码电子', price: 340, image: IMG.camera, tags: ['拍立得', '含相纸'], status: '在售', owner: '周予安', place: '六教小书吧', deduct: 0.3, credit: 4.9 },
  { id: 'I10', title: '智能手环与备用表带', desc: '计步和睡眠监测都正常，续航约 7 天。附三条不同颜色表带，换着搭配很有意思。', category: '数码电子', price: 95, image: IMG.watch, tags: ['三条表带', '续航好'], status: '在售', owner: '苏晚', place: '操场附近', deduct: 0.5, credit: 4.9 },
  { id: 'I11', title: '宿舍小台灯（暖光可调）', desc: '三档色温，灯臂可弯折，夹在床头很稳。因为换了一款更亮的灯，转给需要的同学。', category: '生活好物', price: 38, image: IMG.lamp, tags: ['暖光', '可夹式'], status: '在售', owner: '陈屿', place: 'C7 宿舍', deduct: 0.6, credit: 4.8 },
  { id: 'I12', title: '二手自行车（含车锁）', desc: '上下课代步用，车况良好，刚换过内外胎。附一把 U 型锁。校道骑车很有秋天的感觉。', category: '生活好物', price: 260, image: IMG.bike, tags: ['含车锁', '已换胎'], status: '在售', owner: '何清和', place: '宿舍区车棚', deduct: 0.3, credit: 5.0 },
  { id: 'I13', title: '绿植龟背竹 + 陶瓷花盆', desc: '养了一年的龟背竹，叶片舒展很有精神。连同手工陶瓷盆一起出，适合放在宿舍窗台。', category: '生活好物', price: 45, image: IMG.plant, tags: ['绿植', '陶瓷盆'], status: '在售', owner: '李婕', place: 'C7 宿舍', deduct: 0.5, credit: 4.9 },
  { id: 'I14', title: '帆布双肩包（米白色）', desc: '容量很大，能装下 15 寸电脑和教材。肩带加宽不勒肩，背了一学期，干净无污渍。', category: '生活好物', price: 55, image: IMG.bag, tags: ['米白', '大容量'], status: '已售', owner: '林知夏', place: 'C3 宿舍', deduct: 0.5, credit: 4.7 },
  { id: 'I15', title: '跑步鞋 42 码（穿了两次）', desc: '体育课买的跑鞋，尺码不合适。鞋底几乎无磨损，鞋盒还在。适合 42 码的同学。', category: '生活好物', price: 120, image: IMG.shoes, tags: ['42码', '近全新'], status: '在售', owner: '许清越', place: '操场看台', deduct: 0.5, credit: 4.5 }
]

/**
 * 预设注册名单（与原生版 js/data.js 的 CampusData.roster 保持一致）
 * 注册 / 登录唯一准入：姓名 + 11 位学号 / 工号必须精确命中一条记录。
 * kind：student 学生 / staff 校园员工 / admin 职能部门·管理员；role：注册后获得的角色。
 */
export const ROSTER = [
  // 学生（role: user）
  { name: '林知夏', code: '52242101001', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  { name: '周予安', code: '20260000002', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  { name: '苏晚', code: '20260000003', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  { name: '许知远', code: '20260000004', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  { name: '陈屿', code: '20260000005', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  { name: '沈星回', code: '20260000006', kind: 'student', title: '学生', dept: '计算机学院', role: 'user' },
  // 校园员工：快递员 / 保洁员 / 保安使用工号（role: user）
  { name: '王大力', code: '86000000001', kind: 'staff', title: '快递员', dept: '校园快递服务中心', role: 'user' },
  { name: '王秀兰', code: '86000000002', kind: 'staff', title: '保洁员', dept: '后勤保障部', role: 'user' },
  { name: '赵立军', code: '86000000003', kind: 'staff', title: '保安', dept: '保卫处', role: 'user' },
  // 职能部门 / 管理员：专属工号（role: admin）
  { name: '管理员', code: '90000000001', kind: 'admin', title: '系统管理员', dept: '信息中心', role: 'admin' },
  { name: '张明', code: '91000000001', kind: 'admin', title: '辅导员', dept: '计算机学院', role: 'admin' },
  { name: '李敏', code: '91000000002', kind: 'admin', title: '学院教务', dept: '计算机学院', role: 'admin' },
  { name: '郑海', code: '91000000003', kind: 'admin', title: '后勤管理员', dept: '后勤保障部', role: 'admin' },
  // 超级管理员
  { name: '李婕', code: '20260000001', kind: 'admin', title: '超级管理员', dept: '学生工作处', role: 'superadmin' }
]

export const SEED = {
  images: IMG,
  imageNames: IMAGE_NAMES,
  places: PLACES,
  categories: CATEGORIES,
  statuses: STATUSES
}

/* ============================== 通用工具 ============================== */

const NS = 'campus-vue-'
const KEYS = {
  seeded: NS + 'seeded.v1',
  lost: NS + 'lost.v1',
  errands: NS + 'errands.v1',
  idle: NS + 'idle.v1',
  users: NS + 'users.v1',
  session: NS + 'session.v1',
  ledger: NS + 'ledger.v1',
  favorites: NS + 'favorites.v1',
  feedback: NS + 'feedback.v1',
  messages: NS + 'messages.v1',
  ratings: NS + 'ratings.v1',
  theme: NS + 'theme.v1'
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function uid(prefix) {
  return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
}

/** 在预设注册名单中按「姓名 + 编码」精确配对，未命中返回 null */
function findRoster(name, code) {
  const n = String(name || '').trim()
  const c = String(code || '').trim()
  return ROSTER.find((r) => r.name === n && r.code === c) || null
}

function pad(n) { return n < 10 ? '0' + n : String(n) }
function daysAgo(n) {
  const d = new Date(Date.now() - n * 86400000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function hoursLater(n) { return new Date(Date.now() + (n || 6) * 3600000).toISOString() }

export function formatDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return `${d.getMonth() + 1}月${d.getDate()}日`
}
export function formatFullDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}
/** 倒计时：单一时钟源（uiStore.now）驱动，避免每个组件各自 setInterval */
export function timeLeft(deadline, now = Date.now()) {
  if (!deadline) return { text: '不限时间', expired: false, urgent: false }
  const diff = new Date(deadline).getTime() - now
  if (diff <= 0) return { text: '已超时', expired: true, urgent: true }
  const h = Math.floor(diff / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  const s = Math.floor((diff % 60000) / 1000)
  return {
    text: h > 0 ? `${h} 小时 ${pad(m)} 分` : `${pad(m)} 分 ${pad(s)} 秒`,
    expired: false,
    urgent: h < 2
  }
}

export function statusClass(status) {
  const map = {
    '待认领': 'is-wait', '认领中': 'is-doing', '已归还': 'is-done',
    '待接单': 'is-wait', '进行中': 'is-doing', '已完成': 'is-done', '已取消': 'is-off',
    '在售': 'is-wait', '已售': 'is-done', '已下架': 'is-off'
  }
  return map[status] || 'is-off'
}

/** 兼容在线 credit:{avgScore,count,level} 与离线 credit:number */
export function creditScore(credit) {
  if (credit && typeof credit === 'object') return Number(credit.avgScore) || 5
  const n = Number(credit)
  return Number.isFinite(n) ? n : 5
}

function seedLedger() {
  const rows = [
    { delta: 500, title: '新同学报到礼', type: 'bonus' },
    { delta: 180, title: '完成跑腿 · 代买早餐豆浆油条', type: 'errand' },
    { delta: -60, title: '闲置抵扣 · 宿舍小台灯', type: 'idle' },
    { delta: 260, title: '完成跑腿 · 晚课代取生鲜', type: 'errand' },
    { delta: -90, title: '闲置抵扣 · 复古手账本', type: 'idle' },
    { delta: 490, title: '悬赏入账 · 找回一卡通', type: 'lost' }
  ]
  let balance = 0
  return rows.map((row, i) => {
    balance += row.delta
    return {
      id: 'TX' + String(i + 1).padStart(3, '0'),
      date: new Date(Date.now() - (rows.length - i) * 86400000).toISOString(),
      title: row.title, type: row.type, delta: row.delta, balance
    }
  }).reverse()
}

const DEFAULT_USER = {
  id: 'u-lijie', username: '李婕', studentId: '20260000001', password: '20260000001',
  identity: 'admin', identityLabel: '超级管理员', role: 'superadmin',
  points: 1280, credit: 4.9, joined: '2024-09-01', tasksDone: 12
}

/* ============================== UI Store ============================== */

export const useUiStore = defineStore('ui', () => {
  const theme = ref('light')
  const toasts = ref([])
  const confirmDialog = ref(null)
  const now = ref(Date.now())
  let clockTimer = null
  let toastSeq = 0

  function applyTheme() {
    document.documentElement.dataset.theme = theme.value === 'dark' ? 'dark' : 'light'
  }
  function initTheme() {
    theme.value = read(KEYS.theme, 'light') === 'dark' ? 'dark' : 'light'
    applyTheme()
  }
  function toggleTheme() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
    write(KEYS.theme, theme.value)
    applyTheme()
    toast(theme.value === 'dark' ? '已切换到夜读模式' : '已切换到日光模式')
  }
  function dismiss(id) {
    const i = toasts.value.findIndex((t) => t.id === id)
    if (i !== -1) toasts.value.splice(i, 1)
  }
  function toast(message, type = 'success') {
    const id = ++toastSeq
    toasts.value.push({ id, message: String(message), type })
    window.setTimeout(() => dismiss(id), 3200)
  }
  function confirm(options) {
    confirmDialog.value = {
      title: options.title || '确认操作',
      message: options.message || '',
      confirmText: options.confirmText || '确认',
      cancelText: options.cancelText || '取消',
      onConfirm: options.onConfirm
    }
  }
  function resolveConfirm(ok) {
    const dialog = confirmDialog.value
    if (!dialog) return
    if (!ok) { confirmDialog.value = null; return }
    const result = dialog.onConfirm ? dialog.onConfirm() : true
    if (result === false) return
    confirmDialog.value = null
    if (result && typeof result.then === 'function') {
      result.then((v) => { if (v === false) toast('操作未完成', 'warn') })
    }
  }
  function startClock() {
    if (clockTimer) return
    clockTimer = window.setInterval(() => { now.value = Date.now() }, 1000)
  }
  function stopClock() {
    if (clockTimer) { window.clearInterval(clockTimer); clockTimer = null }
  }

  return { theme, toasts, confirmDialog, now, initTheme, applyTheme, toggleTheme, toast, dismiss, confirm, resolveConfirm, startClock, stopClock }
})

/* ============================== Data Store ============================== */

export const useDataStore = defineStore('data', () => {
  const lost = ref([])
  const errands = ref([])
  const idle = ref([])
  const favorites = ref([])
  const feedback = ref([])
  const messages = ref([])
  const online = ref(false)
  const syncing = ref(false)
  const boardMessages = ref([])
  const localRatings = ref([])
  const lists = { lost, errand: errands, idle }

  function persist(type) {
    const key = type === 'errand' ? KEYS.errands : KEYS[type]
    write(key, lists[type].value)
  }
  function hydrate(type, item) {
    const copy = { ...item }
    if (type === 'errand') copy.deadline = hoursLater(item.deadlineHours || 6)
    if (type === 'lost' && !copy.date) copy.date = daysAgo(1)
    return copy
  }
  function init() {
    if (!read(KEYS.seeded, false)) {
      write(KEYS.lost, SEED_LOST.map((x) => hydrate('lost', x)))
      write(KEYS.errands, SEED_ERRANDS.map((x) => hydrate('errand', x)))
      write(KEYS.idle, SEED_IDLE.map((x) => hydrate('idle', x)))
      write(KEYS.users, [{ ...DEFAULT_USER }])
      write(KEYS.session, null)
      write(KEYS.ledger, seedLedger())
      write(KEYS.favorites, [])
      write(KEYS.feedback, [])
      write(KEYS.messages, [])
      write(KEYS.theme, 'light')
      write(KEYS.seeded, true)
    }
    lost.value = read(KEYS.lost, [])
    errands.value = read(KEYS.errands, [])
    idle.value = read(KEYS.idle, [])
    favorites.value = read(KEYS.favorites, [])
    feedback.value = read(KEYS.feedback, [])
    messages.value = read(KEYS.messages, [])
    localRatings.value = read(KEYS.ratings, [])
    if (!Array.isArray(read(KEYS.users, null))) write(KEYS.users, [{ ...DEFAULT_USER }])
    if (!Array.isArray(read(KEYS.ledger, null))) write(KEYS.ledger, [])
    migrateDefaultUser()
  }
  /** 自愈：旧版默认账号为 8 位学号，升级为 11 位并补齐身份字段（保留积分等其余数据） */
  function migrateDefaultUser() {
    const list = read(KEYS.users, null)
    if (!Array.isArray(list)) return
    let changed = false
    list.forEach((u) => {
      if (u && u.id === DEFAULT_USER.id && u.studentId !== DEFAULT_USER.studentId) {
        u.studentId = DEFAULT_USER.studentId
        u.password = DEFAULT_USER.password
        u.identity = DEFAULT_USER.identity
        u.identityLabel = DEFAULT_USER.identityLabel
        u.role = DEFAULT_USER.role
        changed = true
      }
    })
    if (changed) write(KEYS.users, list)
    const saved = read(KEYS.session, null)
    if (saved && saved.id === DEFAULT_USER.id && saved.studentId !== DEFAULT_USER.studentId) {
      saved.studentId = DEFAULT_USER.studentId
      saved.identity = DEFAULT_USER.identity
      saved.identityLabel = DEFAULT_USER.identityLabel
      saved.role = DEFAULT_USER.role
      write(KEYS.session, saved)
    }
  }
  function getList(type) { return lists[type] ? lists[type].value : [] }
  function getItem(type, id) {
    return getList(type).find((x) => String(x.id) === String(id)) || null
  }
  function setOnline(value) { online.value = !!value }

  /** 在线时把服务端条目 upsert 到内存列表，不写离线缓存，避免污染 file:// 演示数据 */
  function upsert(type, item) {
    if (!item) return
    const list = lists[type].value
    const i = list.findIndex((x) => String(x.id) === String(item.id))
    if (i === -1) list.unshift(item)
    else list.splice(i, 1, item)
  }

  /** 在线：分页拉取全量三类条目 + 当前用户资料 / 流水 / 收藏 / 消息 */
  async function syncFromServer() {
    if (!api.isOnline()) return false
    syncing.value = true
    try {
      const collected = []
      let page = 1
      for (let n = 0; n < 20; n++) {
        const res = await api.get(`/api/items?limit=200&page=${page}`)
        if (!res.ok || !res.data || !Array.isArray(res.data.items)) break
        collected.push(...res.data.items)
        if (collected.length >= (res.data.total || 0) || res.data.items.length < 200) break
        page++
      }
      if (collected.length) {
        lost.value = collected.filter((x) => x.type === 'lost')
        errands.value = collected.filter((x) => x.type === 'errand')
        idle.value = collected.filter((x) => x.type === 'idle')
      }
      const me = api.getToken() ? await api.get('/api/users/me') : null
      if (me && me.ok && me.data) {
        const userStore = useUserStore()
        if (me.data.user) userStore.session = { ...me.data.user }
        if (Array.isArray(me.data.ledger)) useWalletStore().ledger = me.data.ledger
        if (Array.isArray(me.data.favorites)) favorites.value = me.data.favorites.map((x) => (typeof x === 'object' ? x.id : x))
        if (Array.isArray(me.data.messages)) messages.value = me.data.messages
      }
      return true
    } finally {
      syncing.value = false
    }
  }

  /** 在线时若图片是 dataURL，先上传 /api/uploads 换取 /uploads/...；失败保留原图不阻断发布 */
  async function resolveImage(url) {
    if (!api.isOnline()) return url
    const s = String(url || '')
    if (!s.startsWith('data:image/')) return s
    const up = await api.uploadImage(s)
    if (up.ok && up.url) return up.url
    useUiStore().toast(up.message || '图片上传失败，已保留本地图片', 'warn')
    return s
  }

  /** 根据状态变更推断后端状态机动作 */
  function inferAction(type, patch) {
    if (!patch || !patch.status) return null
    if (type === 'lost') {
      if (patch.status === '认领中') return { action: 'claim', payload: { answer: patch.answer } }
      if (patch.status === '已归还') return { action: 'return' }
      if (patch.status === '待认领') return { action: 'cancel' }
    }
    if (type === 'errand') {
      if (patch.status === '进行中') return { action: 'accept' }
      if (patch.status === '已完成') return { action: 'complete' }
      if (patch.status === '已取消') return { action: 'cancel' }
    }
    if (type === 'idle') {
      if (patch.status === '已售') return { action: 'buy', payload: { usePoints: patch.pointsUsed } }
      if (patch.status === '已下架') return { action: 'off' }
      if (patch.status === '在售') return { action: 'on' }
    }
    return null
  }

  async function performAction(type, id, action, payload = {}) {
    if (!api.isOnline()) return { ok: true }
    const res = await api.post(`/api/items/${encodeURIComponent(id)}/actions`, { action, ...payload })
    if (!res.ok) {
      useUiStore().toast(res.message || '操作失败，请稍后重试', 'warn')
      return { ok: false, message: res.message, code: res.code }
    }
    if (res.data?.item) upsert(type, res.data.item)
    if (res.data?.points !== undefined && useUserStore().session) useUserStore().patchSession({ points: res.data.points })
    if (res.message) useUiStore().toast(res.message)
    return { ok: true, data: res.data }
  }

  async function addItem(type, item) {
    if (api.isOnline()) {
      const payload = { ...item, type, image: await resolveImage(item.image), anonymous: !!item.anonymous }
      const res = await api.post('/api/items', payload)
      if (!res.ok) {
        useUiStore().toast(res.message || '发布失败，请稍后重试', 'warn')
        return null
      }
      const serverItem = res.data?.item || { ...payload, id: res.data?.id || uid(String(type).slice(0, 1).toUpperCase()) }
      upsert(type, serverItem)
      if (res.data?.points !== undefined && useUserStore().session) useUserStore().patchSession({ points: res.data.points })
      return serverItem
    }
    const record = {
      id: uid(String(type).slice(0, 1).toUpperCase()),
      createdAt: new Date().toISOString(),
      ...item
    }
    lists[type].value.unshift(record)
    persist(type)
    return record
  }
  async function updateItem(type, id, patch) {
    if (api.isOnline()) {
      const mapped = inferAction(type, patch)
      if (mapped) return performAction(type, id, mapped.action, mapped.payload)
      const allowed = ['title', 'desc', 'place', 'category', 'image', 'reward', 'price', 'anonymous', 'kind', 'question', 'answer', 'date', 'deduct', 'tags']
      const body = {}
      allowed.forEach((k) => { if (patch[k] !== undefined) body[k] = patch[k] })
      if (body.image) body.image = await resolveImage(body.image)
      const res = await api.patch(`/api/items/${encodeURIComponent(id)}`, body)
      if (!res.ok) {
        useUiStore().toast(res.message || '保存失败，请稍后重试', 'warn')
        return false
      }
      if (res.data?.item) upsert(type, res.data.item)
      if (res.message) useUiStore().toast(res.message)
      return true
    }
    const item = getItem(type, id)
    if (!item) return false
    Object.assign(item, patch, { updatedAt: new Date().toISOString() })
    persist(type)
    return true
  }
  function removeItem(type, id) {
    const list = lists[type].value
    const i = list.findIndex((x) => String(x.id) === String(id))
    if (i === -1) return false
    list.splice(i, 1)
    persist(type)
    return true
  }
  function isFavorite(id) { return favorites.value.map(String).includes(String(id)) }
  async function toggleFavorite(id) {
    const key = String(id)
    if (api.isOnline()) {
      let res = await api.post(`/api/users/me/favorites/${encodeURIComponent(key)}`)
      if (res.status === 404) res = await api.post(`/api/items/${encodeURIComponent(key)}/favorite`)
      if (!res.ok) {
        useUiStore().toast(res.message || '收藏操作失败', 'warn')
        return isFavorite(key)
      }
      const added = typeof res.data?.favorited === 'boolean' ? res.data.favorited : !isFavorite(key)
      const i = favorites.value.findIndex((x) => String(x) === key)
      if (added && i === -1) favorites.value.push(key)
      else if (!added && i !== -1) favorites.value.splice(i, 1)
      return added
    }
    const i = favorites.value.findIndex((x) => String(x) === key)
    if (i === -1) favorites.value.push(key)
    else favorites.value.splice(i, 1)
    write(KEYS.favorites, favorites.value)
    return i === -1
  }
  async function addFeedback(payload) {
    if (api.isOnline()) {
      const res = await api.post('/api/feedback', payload)
      if (!res.ok) {
        useUiStore().toast(res.message || '反馈提交失败，请稍后重试', 'warn')
        return null
      }
      const row = { id: res.data?.id || uid('F'), date: new Date().toISOString(), status: '已收到', ...payload }
      feedback.value.unshift(row)
      return row
    }
    const row = { id: uid('F'), date: new Date().toISOString(), status: '已收到', ...payload }
    feedback.value.unshift(row)
    write(KEYS.feedback, feedback.value)
    return row
  }
  async function addMessage(payload) {
    if (api.isOnline() && payload.itemId) {
      const body = { text: payload.text }
      if (payload.parentId) body.parentId = payload.parentId
      const res = await api.post(`/api/items/${encodeURIComponent(payload.itemId)}/messages`, body)
      if (!res.ok) {
        useUiStore().toast(res.message || '留言发送失败', 'warn')
        return null
      }
      const row = {
        id: uid('M'), date: new Date().toISOString(),
        itemId: payload.itemId, text: payload.text,
        parentId: payload.parentId || null,
        senderName: useUserStore().session?.username || '',
        ...payload
      }
      boardMessages.value.unshift(row)
      return row
    }
    const row = { id: uid('M'), date: new Date().toISOString(), ...payload }
    messages.value.unshift(row)
    write(KEYS.messages, messages.value)
    return row
  }

  /** 条目留言板：在线 GET /api/messages?itemId=，离线读本地留言 */
  async function getItemMessages(itemId) {
    if (api.isOnline() && !api.getToken()) return []
    if (api.isOnline()) {
      const res = await api.get(`/api/messages?itemId=${encodeURIComponent(itemId)}`)
      if (!res.ok) return []
      if (Array.isArray(res.data)) return res.data
      if (Array.isArray(res.data?.messages)) return res.data.messages
      return []
    }
    return messages.value.filter((m) => String(m.itemId) === String(itemId))
  }

  /** 信用评价：在线 POST /api/items/:id/rating，离线存本地 */
  async function rateItem(itemId, score, comment) {
    if (api.isOnline()) {
      const res = await api.post(`/api/items/${encodeURIComponent(itemId)}/rating`, { score, comment })
      if (!res.ok) {
        useUiStore().toast(res.message || '评价提交失败', 'warn')
        return null
      }
      return res.data || { score, comment }
    }
    const row = {
      id: uid('R'), itemId: String(itemId),
      fromId: useUserStore().session?.id || '',
      score, comment: comment || '', date: new Date().toISOString()
    }
    localRatings.value.unshift(row)
    write(KEYS.ratings, localRatings.value)
    return row
  }

  /** 评价列表：在线 GET /api/ratings?userId=&itemId=&fromUserId= */
  async function getRatings(params = {}) {
    if (api.isOnline()) {
      const q = new URLSearchParams()
      Object.keys(params).forEach((k) => { if (params[k]) q.set(k, params[k]) })
      const res = await api.get('/api/ratings' + (q.toString() ? '?' + q.toString() : ''))
      if (!res.ok) return []
      return Array.isArray(res.data) ? res.data : (res.data?.ratings || [])
    }
    return localRatings.value.filter((r) => Object.keys(params).every((k) => !params[k] || String(r[k]) === String(params[k])))
  }
  function search(keyword) {
    const q = String(keyword || '').trim().toLowerCase()
    if (!q) return []
    const out = []
    const map = [['lost', '失物招领'], ['errand', '跑腿任务'], ['idle', '校园闲置']]
    map.forEach(([type, label]) => {
      getList(type).forEach((item) => {
        const hay = [item.title, item.desc, item.category, item.place, (item.tags || []).join(' ')].join(' ').toLowerCase()
        if (hay.includes(q)) out.push({ type, label, item })
      })
    })
    return out
  }
  function stats() {
    const l = lost.value, e = errands.value, i = idle.value
    const rows = read(KEYS.ledger, [])
    return {
      lost: l.length,
      errand: e.length,
      idle: i.length,
      total: l.length + e.length + i.length,
      pendingLost: l.filter((x) => x.status === '待认领').length,
      openErrand: e.filter((x) => x.status === '待接单').length,
      onSale: i.filter((x) => x.status === '在售').length,
      pointsFlow: rows.reduce((sum, r) => sum + Math.max(0, r.delta), 0),
      transactions: rows.length
    }
  }

  return {
    lost, errands, idle, favorites, feedback, messages,
    online, syncing, boardMessages, localRatings,
    init, setOnline, syncFromServer, resolveImage, performAction,
    getList, getItem, addItem, updateItem, removeItem,
    isFavorite, toggleFavorite, addFeedback, addMessage,
    getItemMessages, rateItem, getRatings, search, stats
  }
})

/* ============================== Wallet Store ============================== */

export const useWalletStore = defineStore('wallet', () => {
  const ledger = ref([])
  function init() { ledger.value = read(KEYS.ledger, []) }
  function currentPoints() {
    const u = useUserStore().session
    return u ? u.points : 0
  }
  function addPoints(delta, title, type = 'other') {
    const userStore = useUserStore()
    const current = userStore.session
    if (!current) return null
    const fresh = userStore.users.find((u) => u.id === current.id) || current
    const balance = fresh.points + delta
    userStore.users.forEach((u) => { if (u.id === fresh.id) u.points = balance })
    write(KEYS.users, userStore.users)
    const entry = { id: uid('TX'), date: new Date().toISOString(), title: title || '积分变动', type, delta, balance }
    ledger.value.unshift(entry)
    write(KEYS.ledger, ledger.value)
    userStore.patchSession({ points: balance })
    return entry
  }
  function spendPoints(amount, title, type) {
    if (currentPoints() < amount) return false
    addPoints(-amount, title, type)
    return true
  }
  function creditUser(userId, delta, title) {
    const userStore = useUserStore()
    const target = userStore.users.find((u) => u.id === userId)
    if (!target) return false
    target.points += delta
    write(KEYS.users, userStore.users)
    if (userStore.session && userStore.session.id === userId) userStore.patchSession({ points: target.points })
    ledger.value.unshift({ id: uid('TX'), date: new Date().toISOString(), title, type: 'idle', delta, balance: target.points })
    write(KEYS.ledger, ledger.value)
    return true
  }
  return { ledger, init, currentPoints, addPoints, spendPoints, creditUser }
})

/* ============================== User Store ============================== */

export const useUserStore = defineStore('user', () => {
  const users = ref([])
  const session = ref(null)
  const isLoggedIn = computed(() => !!session.value)

  function init() {
    users.value = read(KEYS.users, [])
    session.value = read(KEYS.session, null)
  }
  function patchSession(patch) {
    if (!session.value) return
    session.value = { ...session.value, ...patch }
    // 在线会话以服务端为准，不写入离线缓存，避免 file:// 演示读到后端 ID
    if (!api.isOnline()) write(KEYS.session, session.value)
  }
  function login(username, password) {
    const name = String(username || '').trim()
    const matched = users.value.find((u) =>
      (u.username === name || u.studentId === name) && u.password === String(password || '').trim()
    )
    if (!matched) return { ok: false, message: '姓名 / 学号 / 工号或密码不正确，请重试' }
    // 离线同样校验姓名 + 学号 / 工号配对仍在注册名单中（默认账号李婕已在名单内）
    if (!findRoster(matched.username, matched.studentId)) {
      return { ok: false, code: 'IDENTITY_MISMATCH', message: '该账号的姓名与学号 / 工号不在注册名单中，请联系辅导员或管理员核对。' }
    }
    session.value = { ...matched }
    write(KEYS.session, session.value)
    return { ok: true, user: session.value }
  }
  function register(payload) {
    const name = String(payload.username || '').trim()
    const sid = String(payload.studentId || '').trim()
    if (!name || !sid) return { ok: false, message: '请填写姓名与学号 / 工号' }
    if (!/^\d{11}$/.test(sid)) return { ok: false, code: 'INVALID_STUDENT_ID', message: '学号 / 工号需为 11 位数字' }
    if (users.value.some((u) => u.username === name || u.studentId === sid)) {
      return { ok: false, code: 'ALREADY_EXISTS', message: '该姓名或学号 / 工号已注册，请直接登录' }
    }
    // 注册名单唯一准入：姓名 + 11 位编码必须命中预设名单中的一条记录
    const entry = findRoster(name, sid)
    if (!entry) {
      return {
        ok: false,
        code: 'NOT_IN_ROSTER',
        message: '姓名与学号 / 工号不匹配，未在注册名单中。请联系辅导员、所在学院或相关职能部门（管理员）核对后重试。'
      }
    }
    const created = {
      id: uid('u'), username: name, studentId: sid, password: sid,
      role: entry.role || (entry.kind === 'admin' ? 'admin' : 'user'),
      identity: entry.kind || 'student', identityLabel: entry.title || '',
      points: 0, credit: 5.0, joined: new Date().toISOString().slice(0, 10), tasksDone: 0
    }
    users.value.push(created)
    write(KEYS.users, users.value)
    session.value = { ...created }
    write(KEYS.session, session.value)
    useWalletStore().addPoints(70, '新同学报到礼', 'bonus')
    return { ok: true, user: { ...session.value } }
  }
  function logout() {
    session.value = null
    write(KEYS.session, null)
  }
  function isMine(item) {
    if (!item || !session.value) return false
    const u = session.value
    return item.ownerId === u.id || item.owner === u.username ||
      item.acceptedById === u.id || item.claimedById === u.id
  }
  /** 匿名条目对访客隐藏真实发布者；发布者本人仍看到自己的姓名 */
  function ownerLabel(item) {
    if (!item) return ''
    if (!item.anonymous) return item.owner
    if (session.value && item.ownerId && session.value.id === item.ownerId) return item.owner
    return '匿名同学'
  }
  /** 未登录拦截：toast 提示 + 跳登录页并带回跳地址 */
  function requireAuth(action, redirect) {
    if (session.value) return true
    useUiStore().toast(action ? `登录后即可${action}` : '请先登录', 'warn')
    const target = redirect || router.currentRoute.value.fullPath
    router.push({ path: '/login', query: { redirect: target } })
    return false
  }
  return {
    users, session, isLoggedIn, init, patchSession, login, register, logout, isMine, ownerLabel, requireAuth
  }
})

/* ============================== Auth Store（在线认证门面） ============================== */

/**
 * useAuthStore — 在线认证入口，与 useUserStore 共享 session 状态以保持页面调用兼容。
 * 在线：POST /api/auth/login|register、GET /api/users/me、PATCH /api/users/me、POST /api/auth/logout
 * 离线：自动回退 useUserStore 的 localStorage 校验与名单制注册。
 */
export const useAuthStore = defineStore('auth', () => {
  const userStore = useUserStore()
  const dataStore = useDataStore()
  const ui = useUiStore()
  const token = ref(api.getToken())
  const session = computed(() => userStore.session)
  const isLoggedIn = computed(() => userStore.isLoggedIn)

  function setSession(user) {
    userStore.session = user ? { ...user } : null
    if (!api.isOnline() && user) write(KEYS.session, userStore.session)
  }

  async function login(account, password) {
    const acc = String(account || '').trim()
    const pwd = String(password || '').trim()
    if (!acc || !pwd) return { ok: false, message: '请填写姓名 / 学号与密码' }
    if (api.isOnline()) {
      const body = { username: acc, studentId: /^\d{11}$/.test(acc) ? acc : '', password: pwd }
      const res = await api.post('/api/auth/login', body)
      if (!res.ok) return { ok: false, message: res.message || '登录失败', code: res.code }
      api.setToken(res.data.token)
      token.value = res.data.token
      setSession(res.data.user)
      await dataStore.syncFromServer()
      return { ok: true, user: res.data.user, message: res.message }
    }
    return userStore.login(acc, pwd)
  }

  async function register(payload) {
    const name = String(payload?.username || '').trim()
    const sid = String(payload?.studentId || '').trim()
    const pwd = String(payload?.password || sid).trim()
    if (api.isOnline()) {
      const res = await api.post('/api/auth/register', { username: name, studentId: sid, password: pwd })
      if (!res.ok) return { ok: false, message: res.message || '注册失败', code: res.code }
      api.setToken(res.data.token)
      token.value = res.data.token
      setSession(res.data.user)
      await dataStore.syncFromServer()
      return { ok: true, user: res.data.user, message: res.message }
    }
    return userStore.register({ username: name, studentId: sid })
  }

  /** 刷新页面后依据 token 恢复在线会话；无效 token 自动清除 */
  async function restore() {
    if (!api.isOnline() || !api.getToken()) return false
    const res = await api.get('/api/users/me')
    if (res.ok && res.data?.user) {
      setSession(res.data.user)
      return true
    }
    api.setToken('')
    token.value = ''
    userStore.session = null
    return false
  }

  async function logout() {
    if (api.isOnline() && api.getToken()) await api.post('/api/auth/logout')
    api.setToken('')
    token.value = ''
    userStore.logout()
    return { ok: true }
  }

  /** 提交改名申请（在线 PATCH /api/users/me；离线仅提示） */
  async function requestRename(username, reason) {
    if (!api.isOnline()) return { ok: false, message: '离线演示模式不支持改名审核，请连接后端后使用' }
    const res = await api.patch('/api/users/me', { username, reason })
    if (!res.ok) return { ok: false, message: res.message || '提交失败', code: res.code }
    ui.toast(res.message || '改名申请已提交')
    return { ok: true, data: res.data }
  }

  function ownerLabel(item) { return userStore.ownerLabel(item) }
  function isMine(item) { return userStore.isMine(item) }
  function requireAuth(action, redirect) { return userStore.requireAuth(action, redirect) }

  return { token, session, isLoggedIn, login, register, restore, logout, requestRename, ownerLabel, isMine, requireAuth }
})
