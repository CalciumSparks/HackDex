/**
 * Lightweight offline geo resolution for hackathon listings.
 * No network calls: a curated country table + city dictionary good enough for
 * filtering by city / country / continent facet. Unknown places simply stay null.
 */

export type Continent = "asia" | "europe" | "north-america" | "south-america" | "africa" | "oceania" | "online";

export const CONTINENT_LABELS: Record<Continent, { zh: string; en: string }> = {
  asia: { zh: "亚洲", en: "Asia" },
  europe: { zh: "欧洲", en: "Europe" },
  "north-america": { zh: "北美洲", en: "North America" },
  "south-america": { zh: "南美洲", en: "South America" },
  africa: { zh: "非洲", en: "Africa" },
  oceania: { zh: "大洋洲", en: "Oceania" },
  online: { zh: "线上", en: "Online" },
};

export interface CountryInfo {
  code: string;
  zh: string;
  en: string;
  continent: Continent;
  /** extra aliases used for text matching (lowercase) */
  aliases?: string[];
}

export const COUNTRIES: CountryInfo[] = [
  // Asia
  { code: "CN", zh: "中国", en: "China", continent: "asia", aliases: ["china", "prc", "中国大陆", "内地", "mainland china"] },
  { code: "HK", zh: "中国香港", en: "Hong Kong", continent: "asia", aliases: ["香港", "hong kong", "hong kong sar"] },
  { code: "MO", zh: "中国澳门", en: "Macau", continent: "asia", aliases: ["澳门", "macau", "macao"] },
  { code: "TW", zh: "中国台湾", en: "Taiwan", continent: "asia", aliases: ["台湾", "台北", "新北", "taïwan", "taipei"] },
  { code: "SG", zh: "新加坡", en: "Singapore", continent: "asia", aliases: ["singapore", "新加坡"] },
  { code: "JP", zh: "日本", en: "Japan", continent: "asia", aliases: ["japan", "tokyo", "osaka", "日本", "东京", "大阪"] },
  { code: "KR", zh: "韩国", en: "South Korea", continent: "asia", aliases: ["korea", "south korea", "seoul", "韩国", "首尔"] },
  { code: "IN", zh: "印度", en: "India", continent: "asia", aliases: ["india", "印度", "bharat"] },
  { code: "ID", zh: "印度尼西亚", en: "Indonesia", continent: "asia", aliases: ["indonesia", "jakarta", "印尼", "雅加达"] },
  { code: "MY", zh: "马来西亚", en: "Malaysia", continent: "asia", aliases: ["malaysia", "kuala lumpur", "马来西亚", "吉隆坡"] },
  { code: "TH", zh: "泰国", en: "Thailand", continent: "asia", aliases: ["thailand", "bangkok", "chiang mai", "泰国", "曼谷", "清迈"] },
  { code: "VN", zh: "越南", en: "Vietnam", continent: "asia", aliases: ["vietnam", "viet nam", "hanoi", "ho chi minh", "越南"] },
  { code: "PH", zh: "菲律宾", en: "Philippines", continent: "asia", aliases: ["philippines", "manila", "菲律宾"] },
  { code: "PK", zh: "巴基斯坦", en: "Pakistan", continent: "asia", aliases: ["pakistan", "巴基斯坦"] },
  { code: "BD", zh: "孟加拉国", en: "Bangladesh", continent: "asia", aliases: ["bangladesh", "孟加拉"] },
  { code: "LK", zh: "斯里兰卡", en: "Sri Lanka", continent: "asia", aliases: ["sri lanka"] },
  { code: "NP", zh: "尼泊尔", en: "Nepal", continent: "asia", aliases: ["nepal"] },
  { code: "AE", zh: "阿联酋", en: "United Arab Emirates", continent: "asia", aliases: ["uae", "united arab emirates", "dubai", "abu dhabi", "阿联酋", "迪拜"] },
  { code: "SA", zh: "沙特阿拉伯", en: "Saudi Arabia", continent: "asia", aliases: ["saudi", "riyadh", "沙特"] },
  { code: "IL", zh: "以色列", en: "Israel", continent: "asia", aliases: ["israel", "tel aviv", "以色列"] },
  { code: "TR", zh: "土耳其", en: "Türkiye", continent: "asia", aliases: ["turkey", "türkiye", "istanbul", "土耳其"] },
  { code: "QA", zh: "卡塔尔", en: "Qatar", continent: "asia", aliases: ["qatar", "doha"] },
  { code: "KZ", zh: "哈萨克斯坦", en: "Kazakhstan", continent: "asia", aliases: ["kazakhstan", "almaty"] },
  { code: "GE", zh: "格鲁吉亚", en: "Georgia", continent: "asia", aliases: ["georgia", "tbilisi"] },
  { code: "AM", zh: "亚美尼亚", en: "Armenia", continent: "asia", aliases: ["armenia", "yerevan"] },
  { code: "MN", zh: "蒙古", en: "Mongolia", continent: "asia", aliases: ["mongolia"] },
  // Europe
  { code: "GB", zh: "英国", en: "United Kingdom", continent: "europe", aliases: ["uk", "united kingdom", "britain", "england", "london", "scotland", "edinburgh", "英国", "伦敦"] },
  { code: "DE", zh: "德国", en: "Germany", continent: "europe", aliases: ["germany", "berlin", "munich", "德国", "柏林", "慕尼黑"] },
  { code: "FR", zh: "法国", en: "France", continent: "europe", aliases: ["france", "paris", "法国", "巴黎"] },
  { code: "NL", zh: "荷兰", en: "Netherlands", continent: "europe", aliases: ["netherlands", "amsterdam", "荷兰", "阿姆斯特丹"] },
  { code: "ES", zh: "西班牙", en: "Spain", continent: "europe", aliases: ["spain", "madrid", "barcelona", "西班牙"] },
  { code: "IT", zh: "意大利", en: "Italy", continent: "europe", aliases: ["italy", "milan", "rome", "意大利"] },
  { code: "PL", zh: "波兰", en: "Poland", continent: "europe", aliases: ["poland", "warsaw", "波兰"] },
  { code: "PT", zh: "葡萄牙", en: "Portugal", continent: "europe", aliases: ["portugal", "lisbon", "葡萄牙"] },
  { code: "CH", zh: "瑞士", en: "Switzerland", continent: "europe", aliases: ["switzerland", "zurich", "瑞士"] },
  { code: "SE", zh: "瑞典", en: "Sweden", continent: "europe", aliases: ["sweden", "stockholm", "瑞典"] },
  { code: "NO", zh: "挪威", en: "Norway", continent: "europe", aliases: ["norway", "奥斯陆"] },
  { code: "DK", zh: "丹麦", en: "Denmark", continent: "europe", aliases: ["denmark", "copenhagen", "丹麦"] },
  { code: "FI", zh: "芬兰", en: "Finland", continent: "europe", aliases: ["finland", "helsinki", "芬兰"] },
  { code: "IE", zh: "爱尔兰", en: "Ireland", continent: "europe", aliases: ["ireland", "dublin", "爱尔兰"] },
  { code: "AT", zh: "奥地利", en: "Austria", continent: "europe", aliases: ["austria", "vienna", "奥地利"] },
  { code: "BE", zh: "比利时", en: "Belgium", continent: "europe", aliases: ["belgium", "brussels", "比利时"] },
  { code: "CZ", zh: "捷克", en: "Czechia", continent: "europe", aliases: ["czech", "prague", "捷克"] },
  { code: "HU", zh: "匈牙利", en: "Hungary", continent: "europe", aliases: ["hungary", "budapest", "匈牙利"] },
  { code: "RO", zh: "罗马尼亚", en: "Romania", continent: "europe", aliases: ["romania", "bucharest", "罗马尼亚"] },
  { code: "UA", zh: "乌克兰", en: "Ukraine", continent: "europe", aliases: ["ukraine", "kyiv", "乌克兰"] },
  { code: "EE", zh: "爱沙尼亚", en: "Estonia", continent: "europe", aliases: ["estonia", "tallinn"] },
  { code: "LT", zh: "立陶宛", en: "Lithuania", continent: "europe", aliases: ["lithuania", "vilnius"] },
  { code: "GR", zh: "希腊", en: "Greece", continent: "europe", aliases: ["greece", "athens"] },
  { code: "RS", zh: "塞尔维亚", en: "Serbia", continent: "europe", aliases: ["serbia", "belgrade"] },
  { code: "BG", zh: "保加利亚", en: "Bulgaria", continent: "europe", aliases: ["bulgaria", "sofia"] },
  { code: "HR", zh: "克罗地亚", en: "Croatia", continent: "europe", aliases: ["croatia", "zagreb"] },
  { code: "SK", zh: "斯洛伐克", en: "Slovakia", continent: "europe", aliases: ["slovakia"] },
  { code: "SI", zh: "斯洛文尼亚", en: "Slovenia", continent: "europe", aliases: ["slovenia"] },
  { code: "LU", zh: "卢森堡", en: "Luxembourg", continent: "europe", aliases: ["luxembourg"] },
  // North America
  { code: "US", zh: "美国", en: "United States", continent: "north-america", aliases: ["usa", "u.s.a.", "u.s.", "united states", "america", "美国"] },
  { code: "CA", zh: "加拿大", en: "Canada", continent: "north-america", aliases: ["canada", "加拿大"] },
  { code: "MX", zh: "墨西哥", en: "Mexico", continent: "north-america", aliases: ["mexico", "mexico city", "墨西哥"] },
  { code: "CR", zh: "哥斯达黎加", en: "Costa Rica", continent: "north-america", aliases: ["costa rica"] },
  { code: "CU", zh: "古巴", en: "Cuba", continent: "north-america", aliases: ["cuba"] },
  { code: "JM", zh: "牙买加", en: "Jamaica", continent: "north-america", aliases: ["jamaica"] },
  // South America
  { code: "BR", zh: "巴西", en: "Brazil", continent: "south-america", aliases: ["brazil", "brasil", "sao paulo", "巴西"] },
  { code: "AR", zh: "阿根廷", en: "Argentina", continent: "south-america", aliases: ["argentina", "buenos aires", "阿根廷"] },
  { code: "CO", zh: "哥伦比亚", en: "Colombia", continent: "south-america", aliases: ["colombia", "bogota", "哥伦比亚"] },
  { code: "CL", zh: "智利", en: "Chile", continent: "south-america", aliases: ["chile", "santiago", "智利"] },
  { code: "PE", zh: "秘鲁", en: "Peru", continent: "south-america", aliases: ["peru", "lima", "秘鲁"] },
  { code: "UY", zh: "乌拉圭", en: "Uruguay", continent: "south-america", aliases: ["uruguay"] },
  // Africa
  { code: "NG", zh: "尼日利亚", en: "Nigeria", continent: "africa", aliases: ["nigeria", "lagos", "abuja", "尼日利亚"] },
  { code: "KE", zh: "肯尼亚", en: "Kenya", continent: "africa", aliases: ["kenya", "nairobi", "肯尼亚", "内罗毕"] },
  { code: "ZA", zh: "南非", en: "South Africa", continent: "africa", aliases: ["south africa", "cape town", "johannesburg", "南非"] },
  { code: "EG", zh: "埃及", en: "Egypt", continent: "africa", aliases: ["egypt", "cairo", "埃及"] },
  { code: "GH", zh: "加纳", en: "Ghana", continent: "africa", aliases: ["ghana", "accra"] },
  { code: "RW", zh: "卢旺达", en: "Rwanda", continent: "africa", aliases: ["rwanda", "kigali"] },
  { code: "ET", zh: "埃塞俄比亚", en: "Ethiopia", continent: "africa", aliases: ["ethiopia", "addis ababa"] },
  { code: "MA", zh: "摩洛哥", en: "Morocco", continent: "africa", aliases: ["morocco", "casablanca"] },
  { code: "TN", zh: "突尼斯", en: "Tunisia", continent: "africa", aliases: ["tunisia"] },
  { code: "UG", zh: "乌干达", en: "Uganda", continent: "africa", aliases: ["uganda", "kampala"] },
  { code: "TZ", zh: "坦桑尼亚", en: "Tanzania", continent: "africa", aliases: ["tanzania"] },
  { code: "SN", zh: "塞内加尔", en: "Senegal", continent: "africa", aliases: ["senegal", "dakar"] },
  { code: "CM", zh: "喀麦隆", en: "Cameroon", continent: "africa", aliases: ["cameroon"] },
  // Oceania
  { code: "AU", zh: "澳大利亚", en: "Australia", continent: "oceania", aliases: ["australia", "sydney", "melbourne", "澳大利亚", "悉尼", "墨尔本"] },
  { code: "NZ", zh: "新西兰", en: "New Zealand", continent: "oceania", aliases: ["new zealand", "auckland", "wellington", "新西兰"] },
];

export const COUNTRY_BY_CODE: Record<string, CountryInfo> = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));

interface CityInfo {
  zh: string;
  en: string;
  country: string;
  lat: number;
  lng: number;
  aliases: string[];
}

export const CITIES: CityInfo[] = [
  // Greater China
  { zh: "北京", en: "Beijing", country: "CN", lat: 39.9042, lng: 116.4074, aliases: ["北京", "beijing", "北京市"] },
  { zh: "上海", en: "Shanghai", country: "CN", lat: 31.2304, lng: 121.4737, aliases: ["上海", "shanghai", "上海市"] },
  { zh: "深圳", en: "Shenzhen", country: "CN", lat: 22.5431, lng: 114.0579, aliases: ["深圳", "shenzhen", "深圳市"] },
  { zh: "广州", en: "Guangzhou", country: "CN", lat: 23.1291, lng: 113.2644, aliases: ["广州", "guangzhou", "广州市"] },
  { zh: "杭州", en: "Hangzhou", country: "CN", lat: 30.2741, lng: 120.1551, aliases: ["杭州", "hangzhou", "杭州市"] },
  { zh: "成都", en: "Chengdu", country: "CN", lat: 30.5728, lng: 104.0668, aliases: ["成都", "chengdu", "成都市"] },
  { zh: "重庆", en: "Chongqing", country: "CN", lat: 29.563, lng: 106.5516, aliases: ["重庆", "chongqing", "重庆市"] },
  { zh: "南京", en: "Nanjing", country: "CN", lat: 32.0603, lng: 118.7969, aliases: ["南京", "nanjing", "南京市"] },
  { zh: "武汉", en: "Wuhan", country: "CN", lat: 30.5928, lng: 114.3055, aliases: ["武汉", "wuhan", "武汉市"] },
  { zh: "西安", en: "Xi'an", country: "CN", lat: 34.3416, lng: 108.9398, aliases: ["西安", "xi'an", "xian", "西安市"] },
  { zh: "苏州", en: "Suzhou", country: "CN", lat: 31.2989, lng: 120.5853, aliases: ["苏州", "suzhou", "苏州市"] },
  { zh: "天津", en: "Tianjin", country: "CN", lat: 39.3434, lng: 117.3616, aliases: ["天津", "tianjin", "天津市"] },
  { zh: "长沙", en: "Changsha", country: "CN", lat: 28.2282, lng: 112.9388, aliases: ["长沙", "changsha", "长沙市"] },
  { zh: "郑州", en: "Zhengzhou", country: "CN", lat: 34.7466, lng: 113.6253, aliases: ["郑州", "zhengzhou"] },
  { zh: "青岛", en: "Qingdao", country: "CN", lat: 36.0671, lng: 120.3826, aliases: ["青岛", "qingdao"] },
  { zh: "厦门", en: "Xiamen", country: "CN", lat: 24.4798, lng: 118.0894, aliases: ["厦门", "xiamen"] },
  { zh: "宁波", en: "Ningbo", country: "CN", lat: 29.8683, lng: 121.544, aliases: ["宁波", "ningbo"] },
  { zh: "合肥", en: "Hefei", country: "CN", lat: 31.8206, lng: 117.2272, aliases: ["合肥", "hefei"] },
  { zh: "济南", en: "Jinan", country: "CN", lat: 36.6512, lng: 117.1201, aliases: ["济南", "jinan"] },
  { zh: "福州", en: "Fuzhou", country: "CN", lat: 26.0745, lng: 119.2965, aliases: ["福州", "fuzhou"] },
  { zh: "昆明", en: "Kunming", country: "CN", lat: 25.0389, lng: 102.7183, aliases: ["昆明", "kunming"] },
  { zh: "大连", en: "Dalian", country: "CN", lat: 38.914, lng: 121.6147, aliases: ["大连", "dalian"] },
  { zh: "沈阳", en: "Shenyang", country: "CN", lat: 41.8057, lng: 123.4315, aliases: ["沈阳", "shenyang"] },
  { zh: "哈尔滨", en: "Harbin", country: "CN", lat: 45.8038, lng: 126.535, aliases: ["哈尔滨", "harbin"] },
  { zh: "无锡", en: "Wuxi", country: "CN", lat: 31.4912, lng: 120.3119, aliases: ["无锡", "wuxi"] },
  { zh: "珠海", en: "Zhuhai", country: "CN", lat: 22.271, lng: 113.5767, aliases: ["珠海", "zhuhai"] },
  { zh: "佛山", en: "Foshan", country: "CN", lat: 23.0215, lng: 113.1214, aliases: ["佛山", "foshan"] },
  { zh: "东莞", en: "Dongguan", country: "CN", lat: 23.0207, lng: 113.7518, aliases: ["东莞", "dongguan"] },
  { zh: "南昌", en: "Nanchang", country: "CN", lat: 28.682, lng: 115.8579, aliases: ["南昌", "nanchang"] },
  { zh: "贵阳", en: "Guiyang", country: "CN", lat: 26.647, lng: 106.6302, aliases: ["贵阳", "guiyang"] },
  { zh: "南宁", en: "Nanning", country: "CN", lat: 22.817, lng: 108.3665, aliases: ["南宁", "nanning"] },
  { zh: "太原", en: "Taiyuan", country: "CN", lat: 37.8706, lng: 112.5489, aliases: ["太原", "taiyuan"] },
  { zh: "石家庄", en: "Shijiazhuang", country: "CN", lat: 38.0428, lng: 114.5149, aliases: ["石家庄", "shijiazhuang"] },
  { zh: "香港", en: "Hong Kong", country: "HK", lat: 22.3193, lng: 114.1694, aliases: ["香港", "hong kong", "hongkong"] },
  { zh: "澳门", en: "Macau", country: "MO", lat: 22.1987, lng: 113.5439, aliases: ["澳门", "macau", "macao"] },
  { zh: "台北", en: "Taipei", country: "TW", lat: 25.033, lng: 121.5654, aliases: ["台北", "臺北", "taipei", "台湾", "taiwan", "新北", "new taipei"] },
  // Asia
  { zh: "新加坡", en: "Singapore", country: "SG", lat: 1.3521, lng: 103.8198, aliases: ["新加坡", "singapore"] },
  { zh: "东京", en: "Tokyo", country: "JP", lat: 35.6762, lng: 139.6503, aliases: ["东京", "東京", "tokyo"] },
  { zh: "大阪", en: "Osaka", country: "JP", lat: 34.6937, lng: 135.5023, aliases: ["大阪", "osaka"] },
  { zh: "京都", en: "Kyoto", country: "JP", lat: 35.0116, lng: 135.7681, aliases: ["京都", "kyoto"] },
  { zh: "首尔", en: "Seoul", country: "KR", lat: 37.5665, lng: 126.978, aliases: ["首尔", "서울", "seoul"] },
  { zh: "釜山", en: "Busan", country: "KR", lat: 35.1796, lng: 129.0756, aliases: ["釜山", "busan"] },
  { zh: "班加罗尔", en: "Bengaluru", country: "IN", lat: 12.9716, lng: 77.5946, aliases: ["bengaluru", "bangalore", "班加罗尔"] },
  { zh: "孟买", en: "Mumbai", country: "IN", lat: 19.076, lng: 72.8777, aliases: ["mumbai", "bombay", "孟买"] },
  { zh: "新德里", en: "New Delhi", country: "IN", lat: 28.6139, lng: 77.209, aliases: ["new delhi", "delhi", "新德里", "德里"] },
  { zh: "金奈", en: "Chennai", country: "IN", lat: 13.0827, lng: 80.2707, aliases: ["chennai", "madras", "金奈"] },
  { zh: "海得拉巴", en: "Hyderabad", country: "IN", lat: 17.385, lng: 78.4867, aliases: ["hyderabad", "海得拉巴"] },
  { zh: "浦那", en: "Pune", country: "IN", lat: 18.5204, lng: 73.8567, aliases: ["pune", "浦那"] },
  { zh: "加尔各答", en: "Kolkata", country: "IN", lat: 22.5726, lng: 88.3639, aliases: ["kolkata", "calcutta"] },
  { zh: "艾哈迈达巴德", en: "Ahmedabad", country: "IN", lat: 23.0225, lng: 72.5714, aliases: ["ahmedabad"] },
  { zh: "斋浦尔", en: "Jaipur", country: "IN", lat: 26.9124, lng: 75.7873, aliases: ["jaipur"] },
  { zh: "昌迪加尔", en: "Chandigarh", country: "IN", lat: 30.7333, lng: 76.7794, aliases: ["chandigarh"] },
  { zh: "诺伊达", en: "Noida", country: "IN", lat: 28.5355, lng: 77.391, aliases: ["noida", "greater noida"] },
  { zh: "古尔冈", en: "Gurugram", country: "IN", lat: 28.4595, lng: 77.0266, aliases: ["gurugram", "gurgaon", "gurugram, delhi ncr"] },
  { zh: "科钦", en: "Kochi", country: "IN", lat: 9.9312, lng: 76.2673, aliases: ["kochi", "cochin"] },
  { zh: "哥印拜陀", en: "Coimbatore", country: "IN", lat: 11.0168, lng: 76.9558, aliases: ["coimbatore"] },
  { zh: "勒克瑙", en: "Lucknow", country: "IN", lat: 26.8467, lng: 80.9462, aliases: ["lucknow"] },
  { zh: "印多尔", en: "Indore", country: "IN", lat: 22.7196, lng: 75.8577, aliases: ["indore"] },
  { zh: "帕特纳", en: "Patna", country: "IN", lat: 25.5941, lng: 85.1376, aliases: ["patna"] },
  { zh: "博帕尔", en: "Bhopal", country: "IN", lat: 23.2599, lng: 77.4126, aliases: ["bhopal"] },
  { zh: "那格浦尔", en: "Nagpur", country: "IN", lat: 21.1458, lng: 79.0882, aliases: ["nagpur"] },
  { zh: "苏拉特", en: "Surat", country: "IN", lat: 21.1702, lng: 72.8311, aliases: ["surat"] },
  { zh: "维沙卡帕特南", en: "Visakhapatnam", country: "IN", lat: 17.6868, lng: 83.2185, aliases: ["visakhapatnam", "vizag"] },
  { zh: "迈索尔", en: "Mysuru", country: "IN", lat: 12.2958, lng: 76.6394, aliases: ["mysuru", "mysore"] },
  { zh: "蒂鲁凡南塔普拉姆", en: "Thiruvananthapuram", country: "IN", lat: 8.5241, lng: 76.9366, aliases: ["thiruvananthapuram", "trivandrum"] },
  { zh: "雅加达", en: "Jakarta", country: "ID", lat: -6.2088, lng: 106.8456, aliases: ["jakarta", "雅加达"] },
  { zh: "吉隆坡", en: "Kuala Lumpur", country: "MY", lat: 3.139, lng: 101.6869, aliases: ["kuala lumpur", "吉隆坡"] },
  { zh: "曼谷", en: "Bangkok", country: "TH", lat: 13.7563, lng: 100.5018, aliases: ["bangkok", "曼谷"] },
  { zh: "清迈", en: "Chiang Mai", country: "TH", lat: 18.7883, lng: 98.9853, aliases: ["chiang mai", "清迈"] },
  { zh: "胡志明市", en: "Ho Chi Minh City", country: "VN", lat: 10.8231, lng: 106.6297, aliases: ["ho chi minh", "saigon", "hcmc", "胡志明"] },
  { zh: "河内", en: "Hanoi", country: "VN", lat: 21.0278, lng: 105.8342, aliases: ["hanoi", "河内"] },
  { zh: "马尼拉", en: "Manila", country: "PH", lat: 14.5995, lng: 120.9842, aliases: ["manila", "马尼拉"] },
  { zh: "迪拜", en: "Dubai", country: "AE", lat: 25.2048, lng: 55.2708, aliases: ["dubai", "迪拜"] },
  { zh: "阿布扎比", en: "Abu Dhabi", country: "AE", lat: 24.4539, lng: 54.3773, aliases: ["abu dhabi"] },
  { zh: "特拉维夫", en: "Tel Aviv", country: "IL", lat: 32.0853, lng: 34.7818, aliases: ["tel aviv"] },
  { zh: "伊斯坦布尔", en: "Istanbul", country: "TR", lat: 41.0082, lng: 28.9784, aliases: ["istanbul"] },
  { zh: "多哈", en: "Doha", country: "QA", lat: 25.2854, lng: 51.531, aliases: ["doha"] },
  { zh: "利雅得", en: "Riyadh", country: "SA", lat: 24.7136, lng: 46.6753, aliases: ["riyadh"] },
  { zh: "卡拉奇", en: "Karachi", country: "PK", lat: 24.8607, lng: 67.0011, aliases: ["karachi"] },
  { zh: "拉合尔", en: "Lahore", country: "PK", lat: 31.5204, lng: 74.3587, aliases: ["lahore"] },
  { zh: "伊斯兰堡", en: "Islamabad", country: "PK", lat: 33.6844, lng: 73.0479, aliases: ["islamabad"] },
  { zh: "达卡", en: "Dhaka", country: "BD", lat: 23.8103, lng: 90.4125, aliases: ["dhaka"] },
  { zh: "加德满都", en: "Kathmandu", country: "NP", lat: 27.7172, lng: 85.324, aliases: ["kathmandu"] },
  // Europe
  { zh: "伦敦", en: "London", country: "GB", lat: 51.5074, lng: -0.1278, aliases: ["london", "伦敦"] },
  { zh: "剑桥", en: "Cambridge", country: "GB", lat: 52.2053, lng: 0.1218, aliases: ["cambridge"] },
  { zh: "牛津", en: "Oxford", country: "GB", lat: 51.752, lng: -1.2577, aliases: ["oxford"] },
  { zh: "曼彻斯特", en: "Manchester", country: "GB", lat: 53.4808, lng: -2.2426, aliases: ["manchester"] },
  { zh: "爱丁堡", en: "Edinburgh", country: "GB", lat: 55.9533, lng: -3.1883, aliases: ["edinburgh"] },
  { zh: "伯明翰", en: "Birmingham", country: "GB", lat: 52.4862, lng: -1.8904, aliases: ["birmingham"] },
  { zh: "柏林", en: "Berlin", country: "DE", lat: 52.52, lng: 13.405, aliases: ["berlin", "柏林"] },
  { zh: "慕尼黑", en: "Munich", country: "DE", lat: 48.1351, lng: 11.582, aliases: ["munich", "münchen", "慕尼黑"] },
  { zh: "巴黎", en: "Paris", country: "FR", lat: 48.8566, lng: 2.3522, aliases: ["paris", "巴黎"] },
  { zh: "阿姆斯特丹", en: "Amsterdam", country: "NL", lat: 52.3676, lng: 4.9041, aliases: ["amsterdam"] },
  { zh: "马德里", en: "Madrid", country: "ES", lat: 40.4168, lng: -3.7038, aliases: ["madrid"] },
  { zh: "巴塞罗那", en: "Barcelona", country: "ES", lat: 41.3874, lng: 2.1686, aliases: ["barcelona"] },
  { zh: "米兰", en: "Milan", country: "IT", lat: 45.4642, lng: 9.19, aliases: ["milan", "milano"] },
  { zh: "罗马", en: "Rome", country: "IT", lat: 41.9028, lng: 12.4964, aliases: ["rome", "roma"] },
  { zh: "苏黎世", en: "Zurich", country: "CH", lat: 47.3769, lng: 8.5417, aliases: ["zurich", "zürich"] },
  { zh: "华沙", en: "Warsaw", country: "PL", lat: 52.2297, lng: 21.0122, aliases: ["warsaw", "warszawa"] },
  { zh: "里斯本", en: "Lisbon", country: "PT", lat: 38.7223, lng: -9.1393, aliases: ["lisbon", "lisboa"] },
  { zh: "斯德哥尔摩", en: "Stockholm", country: "SE", lat: 59.3293, lng: 18.0686, aliases: ["stockholm"] },
  { zh: "哥本哈根", en: "Copenhagen", country: "DK", lat: 55.6761, lng: 12.5683, aliases: ["copenhagen", "københavn"] },
  { zh: "赫尔辛基", en: "Helsinki", country: "FI", lat: 60.1699, lng: 24.9384, aliases: ["helsinki"] },
  { zh: "都柏林", en: "Dublin", country: "IE", lat: 53.3498, lng: -6.2603, aliases: ["dublin"] },
  { zh: "维也纳", en: "Vienna", country: "AT", lat: 48.2082, lng: 16.3738, aliases: ["vienna", "wien"] },
  { zh: "布鲁塞尔", en: "Brussels", country: "BE", lat: 50.8503, lng: 4.3517, aliases: ["brussels"] },
  { zh: "布拉格", en: "Prague", country: "CZ", lat: 50.0755, lng: 14.4378, aliases: ["prague", "praha"] },
  { zh: "塔林", en: "Tallinn", country: "EE", lat: 59.437, lng: 24.7536, aliases: ["tallinn"] },
  { zh: "贝尔格莱德", en: "Belgrade", country: "RS", lat: 44.7866, lng: 20.4489, aliases: ["belgrade"] },
  // North America
  { zh: "纽约", en: "New York", country: "US", lat: 40.7128, lng: -74.006, aliases: ["new york", "nyc", "new york city", "纽约"] },
  { zh: "旧金山", en: "San Francisco", country: "US", lat: 37.7749, lng: -122.4194, aliases: ["san francisco", "sf", "旧金山"] },
  { zh: "洛杉矶", en: "Los Angeles", country: "US", lat: 34.0522, lng: -118.2437, aliases: ["los angeles", "洛杉矶"] },
  { zh: "圣何塞", en: "San Jose", country: "US", lat: 37.3382, lng: -121.8863, aliases: ["san jose", "圣何塞"] },
  { zh: "圣克拉拉", en: "Santa Clara", country: "US", lat: 37.3541, lng: -121.9552, aliases: ["santa clara"] },
  { zh: "西雅图", en: "Seattle", country: "US", lat: 47.6062, lng: -122.3321, aliases: ["seattle", "西雅图"] },
  { zh: "波士顿", en: "Boston", country: "US", lat: 42.3601, lng: -71.0589, aliases: ["boston", "波士顿"] },
  { zh: "剑桥市", en: "Cambridge, MA", country: "US", lat: 42.3736, lng: -71.1097, aliases: ["cambridge, ma", "cambridge, massachusetts"] },
  { zh: "芝加哥", en: "Chicago", country: "US", lat: 41.8781, lng: -87.6298, aliases: ["chicago", "芝加哥"] },
  { zh: "奥斯汀", en: "Austin", country: "US", lat: 30.2672, lng: -97.7431, aliases: ["austin", "奥斯汀"] },
  { zh: "休斯顿", en: "Houston", country: "US", lat: 29.7604, lng: -95.3698, aliases: ["houston", "休斯顿"] },
  { zh: "达拉斯", en: "Dallas", country: "US", lat: 32.7767, lng: -96.797, aliases: ["dallas"] },
  { zh: "亚特兰大", en: "Atlanta", country: "US", lat: 33.749, lng: -84.388, aliases: ["atlanta"] },
  { zh: "迈阿密", en: "Miami", country: "US", lat: 25.7617, lng: -80.1918, aliases: ["miami"] },
  { zh: "华盛顿", en: "Washington, DC", country: "US", lat: 38.9072, lng: -77.0369, aliases: ["washington, dc", "washington dc", "washington d.c.", "washington, d.c."] },
  { zh: "费城", en: "Philadelphia", country: "US", lat: 39.9526, lng: -75.1652, aliases: ["philadelphia", "费城"] },
  { zh: "匹兹堡", en: "Pittsburgh", country: "US", lat: 40.4406, lng: -79.9959, aliases: ["pittsburgh", "匹兹堡"] },
  { zh: "安娜堡", en: "Ann Arbor", country: "US", lat: 42.2808, lng: -83.743, aliases: ["ann arbor"] },
  { zh: "麦迪逊", en: "Madison", country: "US", lat: 43.0731, lng: -89.4012, aliases: ["madison"] },
  { zh: "厄巴纳-香槟", en: "Champaign", country: "US", lat: 40.1164, lng: -88.2434, aliases: ["champaign", "urbana"] },
  { zh: "西拉法叶", en: "West Lafayette", country: "US", lat: 40.4259, lng: -86.9081, aliases: ["west lafayette"] },
  { zh: "普林斯顿", en: "Princeton", country: "US", lat: 40.3573, lng: -74.6672, aliases: ["princeton"] },
  { zh: "纽瓦克", en: "Newark", country: "US", lat: 40.7357, lng: -74.1724, aliases: ["newark"] },
  { zh: "尔湾", en: "Irvine", country: "US", lat: 33.6846, lng: -117.8265, aliases: ["irvine"] },
  { zh: "圣迭戈", en: "San Diego", country: "US", lat: 32.7157, lng: -117.1611, aliases: ["san diego"] },
  { zh: "圣巴巴拉", en: "Santa Barbara", country: "US", lat: 34.4208, lng: -119.6982, aliases: ["santa barbara"] },
  { zh: "圣克鲁兹", en: "Santa Cruz", country: "US", lat: 36.9741, lng: -122.0308, aliases: ["santa cruz"] },
  { zh: "伯克利", en: "Berkeley", country: "US", lat: 37.8715, lng: -122.273, aliases: ["berkeley"] },
  { zh: "帕洛阿尔托", en: "Palo Alto", country: "US", lat: 37.4419, lng: -122.143, aliases: ["palo alto"] },
  { zh: "山景城", en: "Mountain View", country: "US", lat: 37.3861, lng: -122.0839, aliases: ["mountain view"] },
  { zh: "盐湖城", en: "Salt Lake City", country: "US", lat: 40.7608, lng: -111.891, aliases: ["salt lake city"] },
  { zh: "丹佛", en: "Denver", country: "US", lat: 39.7392, lng: -104.9903, aliases: ["denver"] },
  { zh: "凤凰城", en: "Phoenix", country: "US", lat: 33.4484, lng: -112.074, aliases: ["phoenix"] },
  { zh: "拉斯维加斯", en: "Las Vegas", country: "US", lat: 36.1699, lng: -115.1398, aliases: ["las vegas"] },
  { zh: "罗利", en: "Raleigh", country: "US", lat: 35.7796, lng: -78.6382, aliases: ["raleigh"] },
  { zh: "夏洛特", en: "Charlotte", country: "US", lat: 35.2271, lng: -80.8431, aliases: ["charlotte"] },
  { zh: "纳什维尔", en: "Nashville", country: "US", lat: 36.1627, lng: -86.7816, aliases: ["nashville"] },
  { zh: "哥伦布", en: "Columbus", country: "US", lat: 39.9612, lng: -82.9988, aliases: ["columbus"] },
  { zh: "克利夫兰", en: "Cleveland", country: "US", lat: 41.4993, lng: -81.6944, aliases: ["cleveland"] },
  { zh: "布法罗", en: "Buffalo", country: "US", lat: 42.8864, lng: -78.8784, aliases: ["buffalo"] },
  { zh: "罗切斯特", en: "Rochester", country: "US", lat: 43.1566, lng: -77.6088, aliases: ["rochester"] },
  { zh: "特洛伊", en: "Troy", country: "US", lat: 42.7284, lng: -73.6918, aliases: ["troy, ny", "rpi"] },
  { zh: "纽黑文", en: "New Haven", country: "US", lat: 41.3083, lng: -72.9279, aliases: ["new haven"] },
  { zh: "普罗维登斯", en: "Providence", country: "US", lat: 41.824, lng: -71.4128, aliases: ["providence"] },
  { zh: "巴尔的摩", en: "Baltimore", country: "US", lat: 39.2904, lng: -76.6122, aliases: ["baltimore"] },
  { zh: "里士满", en: "Richmond", country: "US", lat: 37.5407, lng: -77.436, aliases: ["richmond"] },
  { zh: "诺克斯维尔", en: "Knoxville", country: "US", lat: 35.9606, lng: -83.9207, aliases: ["knoxville"] },
  { zh: "盖恩斯维尔", en: "Gainesville", country: "US", lat: 29.6516, lng: -82.3248, aliases: ["gainesville"] },
  { zh: "奥兰多", en: "Orlando", country: "US", lat: 28.5383, lng: -81.3792, aliases: ["orlando"] },
  { zh: "坦帕", en: "Tampa", country: "US", lat: 27.9506, lng: -82.4572, aliases: ["tampa"] },
  { zh: "伯明翰市", en: "Birmingham, AL", country: "US", lat: 33.5186, lng: -86.8104, aliases: ["birmingham, al"] },
  { zh: "底特律", en: "Detroit", country: "US", lat: 42.3314, lng: -83.0458, aliases: ["detroit"] },
  { zh: "印第安纳波利斯", en: "Indianapolis", country: "US", lat: 39.7684, lng: -86.1581, aliases: ["indianapolis"] },
  { zh: "密尔沃基", en: "Milwaukee", country: "US", lat: 43.0389, lng: -87.9065, aliases: ["milwaukee"] },
  { zh: "明尼阿波利斯", en: "Minneapolis", country: "US", lat: 44.9778, lng: -93.265, aliases: ["minneapolis"] },
  { zh: "堪萨斯城", en: "Kansas City", country: "US", lat: 39.0997, lng: -94.5786, aliases: ["kansas city"] },
  { zh: "圣路易斯", en: "St. Louis", country: "US", lat: 38.627, lng: -90.1994, aliases: ["st. louis", "saint louis"] },
  { zh: "新奥尔良", en: "New Orleans", country: "US", lat: 29.9511, lng: -90.0715, aliases: ["new orleans"] },
  { zh: "多伦多", en: "Toronto", country: "CA", lat: 43.6532, lng: -79.3832, aliases: ["toronto", "多伦多", "north york", "mississauga"] },
  { zh: "滑铁卢", en: "Waterloo", country: "CA", lat: 43.4643, lng: -80.5204, aliases: ["waterloo", "滑铁卢"] },
  { zh: "温哥华", en: "Vancouver", country: "CA", lat: 49.2827, lng: -123.1207, aliases: ["vancouver", "温哥华", "burnaby"] },
  { zh: "蒙特利尔", en: "Montreal", country: "CA", lat: 45.5019, lng: -73.5674, aliases: ["montreal", "montréal", "蒙特利尔"] },
  { zh: "渥太华", en: "Ottawa", country: "CA", lat: 45.4215, lng: -75.6972, aliases: ["ottawa", "渥太华"] },
  { zh: "伦敦市", en: "London, ON", country: "CA", lat: 43.0086, lng: -81.248, aliases: ["london, ontario", "london, on"] },
  { zh: "汉密尔顿", en: "Hamilton", country: "CA", lat: 43.2557, lng: -79.8711, aliases: ["hamilton, ontario", "hamilton, on", "hamilton"] },
  { zh: "金斯顿", en: "Kingston, ON", country: "CA", lat: 44.2312, lng: -76.486, aliases: ["kingston, ontario", "kingston, on"] },
  { zh: "奥沙瓦", en: "Oshawa", country: "CA", lat: 43.8971, lng: -78.8658, aliases: ["oshawa"] },
  { zh: "温尼伯", en: "Winnipeg", country: "CA", lat: 49.8951, lng: -97.1384, aliases: ["winnipeg"] },
  { zh: "卡尔加里", en: "Calgary", country: "CA", lat: 51.0447, lng: -114.0719, aliases: ["calgary"] },
  { zh: "埃德蒙顿", en: "Edmonton", country: "CA", lat: 53.5461, lng: -113.4938, aliases: ["edmonton"] },
  { zh: "维多利亚", en: "Victoria", country: "CA", lat: 48.4284, lng: -123.3656, aliases: ["victoria, bc", "victoria, british columbia"] },
  { zh: "舍布鲁克", en: "Sherbrooke", country: "CA", lat: 45.4042, lng: -71.8929, aliases: ["sherbrooke"] },
  { zh: "哈利法克斯", en: "Halifax", country: "CA", lat: 44.6488, lng: -63.5752, aliases: ["halifax", "wolfville"] },
  { zh: "墨西哥城", en: "Mexico City", country: "MX", lat: 19.4326, lng: -99.1332, aliases: ["mexico city", "cdmx", "ciudad de méxico", "墨西哥城"] },
  { zh: "瓜达拉哈拉", en: "Guadalajara", country: "MX", lat: 20.6597, lng: -103.3496, aliases: ["guadalajara"] },
  { zh: "蒙特雷", en: "Monterrey", country: "MX", lat: 25.6866, lng: -100.3161, aliases: ["monterrey"] },
  // South America
  { zh: "圣保罗", en: "São Paulo", country: "BR", lat: -23.5505, lng: -46.6333, aliases: ["são paulo", "sao paulo"] },
  { zh: "里约热内卢", en: "Rio de Janeiro", country: "BR", lat: -22.9068, lng: -43.1729, aliases: ["rio de janeiro"] },
  { zh: "布宜诺斯艾利斯", en: "Buenos Aires", country: "AR", lat: -34.6037, lng: -58.3816, aliases: ["buenos aires"] },
  { zh: "波哥大", en: "Bogotá", country: "CO", lat: 4.711, lng: -74.0721, aliases: ["bogotá", "bogota"] },
  { zh: "圣地亚哥", en: "Santiago", country: "CL", lat: -33.4489, lng: -70.6693, aliases: ["santiago"] },
  { zh: "利马", en: "Lima", country: "PE", lat: -12.0464, lng: -77.0428, aliases: ["lima"] },
  // Africa
  { zh: "拉各斯", en: "Lagos", country: "NG", lat: 6.5244, lng: 3.3792, aliases: ["lagos"] },
  { zh: "阿布贾", en: "Abuja", country: "NG", lat: 9.0765, lng: 7.3986, aliases: ["abuja"] },
  { zh: "内罗毕", en: "Nairobi", country: "KE", lat: -1.2921, lng: 36.8219, aliases: ["nairobi"] },
  { zh: "开普敦", en: "Cape Town", country: "ZA", lat: -33.9249, lng: 18.4241, aliases: ["cape town"] },
  { zh: "约翰内斯堡", en: "Johannesburg", country: "ZA", lat: -26.2041, lng: 28.0473, aliases: ["johannesburg"] },
  { zh: "开罗", en: "Cairo", country: "EG", lat: 30.0444, lng: 31.2357, aliases: ["cairo"] },
  { zh: "阿克拉", en: "Accra", country: "GH", lat: 5.6037, lng: -0.187, aliases: ["accra"] },
  { zh: "基加利", en: "Kigali", country: "RW", lat: -1.9441, lng: 30.0619, aliases: ["kigali"] },
  { zh: "亚的斯亚贝巴", en: "Addis Ababa", country: "ET", lat: 9.03, lng: 38.74, aliases: ["addis ababa"] },
  { zh: "卡萨布兰卡", en: "Casablanca", country: "MA", lat: 33.5731, lng: -7.5898, aliases: ["casablanca"] },
  { zh: "突尼斯市", en: "Tunis", country: "TN", lat: 36.8065, lng: 10.1815, aliases: ["tunis"] },
  { zh: "坎帕拉", en: "Kampala", country: "UG", lat: 0.3476, lng: 32.5825, aliases: ["kampala"] },
  { zh: "达累斯萨拉姆", en: "Dar es Salaam", country: "TZ", lat: -6.7924, lng: 39.2083, aliases: ["dar es salaam"] },
  { zh: "达喀尔", en: "Dakar", country: "SN", lat: 14.7167, lng: -17.4677, aliases: ["dakar"] },
  // Oceania
  { zh: "悉尼", en: "Sydney", country: "AU", lat: -33.8688, lng: 151.2093, aliases: ["sydney", "悉尼"] },
  { zh: "墨尔本", en: "Melbourne", country: "AU", lat: -37.8136, lng: 144.9631, aliases: ["melbourne", "墨尔本"] },
  { zh: "布里斯班", en: "Brisbane", country: "AU", lat: -27.4698, lng: 153.0251, aliases: ["brisbane"] },
  { zh: "珀斯", en: "Perth", country: "AU", lat: -31.9505, lng: 115.8605, aliases: ["perth"] },
  { zh: "阿德莱德", en: "Adelaide", country: "AU", lat: -34.9285, lng: 138.6007, aliases: ["adelaide"] },
  { zh: "奥克兰", en: "Auckland", country: "NZ", lat: -36.8485, lng: 174.7633, aliases: ["auckland"] },
  { zh: "惠灵顿", en: "Wellington", country: "NZ", lat: -41.2865, lng: 174.7762, aliases: ["wellington"] },
];

/** US state name / abbreviation → a representative city, used when only the state is given. */
const US_STATES: Record<string, string> = {
  alabama: "Birmingham, AL", al: "Birmingham, AL",
  alaska: "Seattle", ak: "Seattle",
  arizona: "Phoenix",
  arkansas: "Dallas",
  california: "Los Angeles", ca: "Los Angeles",
  colorado: "Denver", co: "Denver",
  connecticut: "New Haven", ct: "New Haven",
  delaware: "Philadelphia", de: "Philadelphia",
  "district of columbia": "Washington, DC", dc: "Washington, DC",
  florida: "Orlando", fl: "Orlando",
  georgia: "Atlanta", ga: "Atlanta",
  illinois: "Chicago", il: "Chicago",
  indiana: "West Lafayette", in: "West Lafayette",
  iowa: "Madison", ia: "Madison",
  kansas: "Kansas City", ks: "Kansas City",
  kentucky: "Nashville", ky: "Nashville",
  louisiana: "New Orleans", la: "New Orleans",
  maryland: "Baltimore", md: "Baltimore",
  massachusetts: "Boston", ma: "Boston",
  michigan: "Ann Arbor", mi: "Ann Arbor",
  minnesota: "Minneapolis", mn: "Minneapolis",
  mississippi: "New Orleans", ms: "New Orleans",
  missouri: "St. Louis", mo: "St. Louis",
  nebraska: "Kansas City", ne: "Kansas City",
  nevada: "Las Vegas", nv: "Las Vegas",
  "new hampshire": "Boston", nh: "Boston",
  "new jersey": "Newark", nj: "Newark",
  "new mexico": "Phoenix", nm: "Phoenix",
  "new york": "New York", ny: "New York",
  "north carolina": "Raleigh", nc: "Raleigh",
  "north dakota": "Minneapolis", nd: "Minneapolis",
  ohio: "Columbus", oh: "Columbus",
  oklahoma: "Dallas", ok: "Dallas",
  oregon: "Seattle", or: "Seattle",
  pennsylvania: "Philadelphia", pa: "Philadelphia",
  "rhode island": "Providence", ri: "Providence",
  "south carolina": "Charlotte", sc: "Charlotte",
  "south dakota": "Minneapolis", sd: "Minneapolis",
  tennessee: "Nashville", tn: "Nashville",
  texas: "Austin", tx: "Austin",
  utah: "Salt Lake City", ut: "Salt Lake City",
  vermont: "Boston", vt: "Boston",
  virginia: "Richmond", va: "Richmond",
  washington: "Seattle", wa: "Seattle",
  "west virginia": "Columbus", wv: "Columbus",
  wisconsin: "Madison", wi: "Madison",
  wyoming: "Denver", wy: "Denver",
};

const CITY_BY_EN: Map<string, CityInfo> = new Map();
const CITY_BY_ALIAS: Map<string, CityInfo> = new Map();
for (const c of CITIES) {
  CITY_BY_EN.set(c.en.toLowerCase(), c);
  for (const a of c.aliases) CITY_BY_ALIAS.set(a.toLowerCase(), c);
}
// Make sure US-state fallbacks are resolved through the city dictionary.
const STATE_TO_CITY = Object.fromEntries(
  Object.entries(US_STATES).map(([k, v]) => [k, CITY_BY_EN.get(v.toLowerCase())!]).filter(([, v]) => v),
) as Record<string, CityInfo>;

/**
 * Flat alias → Chinese city label lookup, exported so the merge layer can mark a
 * source-provided city string as "geo-resolved" when it maps back to one of our cities
 * (e.g. venue "Columbia University" resolved to 纽约 by the Devpost adapter).
 */
export const CITY_ALIAS_LIST: [string, string][] = (() => {
  const out: [string, string][] = [];
  for (const [alias, city] of CITY_BY_ALIAS) out.push([alias, city.zh]);
  return out;
})();

export interface GeoHit {
  cityZh: string | null;
  cityEn: string | null;
  region: string | null;
  country: string;
  countryCode: string;
  countryZh: string;
  countryEn: string;
  continent: Continent;
  lat: number | null;
  lng: number | null;
  confidence: number; // 0..1
}

function hitFromCity(c: CityInfo, confidence = 0.8): GeoHit {
  const country = COUNTRY_BY_CODE[c.country];
  return {
    cityZh: c.zh,
    cityEn: c.en,
    region: c.country === "US" || c.country === "CA" ? c.en.split(", ")[1] ?? null : null,
    country: country.en,
    countryCode: country.code,
    countryZh: country.zh,
    countryEn: country.en,
    continent: country.continent,
    lat: c.lat,
    lng: c.lng,
    confidence,
  };
}

/** Resolve a free-text location ("San Francisco, California, USA", "Raipur, Chhattisgarh, India"). */
export function resolveLocation(text: string | null | undefined): GeoHit | null {
  if (!text) return null;
  const raw = text.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  // explicit "City, ST" matches first (longest alias wins)
  let bestAlias: CityInfo | null = null;
  let bestLen = 0;
  for (const [alias, city] of CITY_BY_ALIAS) {
    if (alias.length <= bestLen) continue;
    if (isAsciiWord(alias)) {
      // For ASCII aliases require word boundaries so "sf" doesn't match inside "westfield".
      const re = new RegExp(`(^|[^a-z0-9])${escapeRe(alias)}([^a-z0-9]|$)`);
      if (re.test(lower)) {
        bestAlias = city;
        bestLen = alias.length;
      }
    } else if (lower.includes(alias)) {
      bestAlias = city;
      bestLen = alias.length;
    }
  }
  if (bestAlias) return hitFromCity(bestAlias, lower.includes(",") ? 0.85 : 0.75);

  // "City, State" without a known city → US state fallback
  const m = lower.match(/,\s*([a-z .]+?)\s*(?:,\s*(?:usa|us|united states)\s*)?$/);
  if (m && STATE_TO_CITY[m[1].trim()]) return hitFromCity(STATE_TO_CITY[m[1].trim()], 0.5);

  // country-only match (longest alias wins)
  let bestCountry: CountryInfo | null = null;
  let bestCLen = 0;
  for (const c of COUNTRIES) {
    for (const alias of [c.en, ...(c.aliases ?? [])]) {
      const a = alias.toLowerCase();
      if (a.length <= bestCLen) continue;
      if (isAsciiWord(a)) {
        if (new RegExp(`(^|[^a-z])${escapeRe(a)}([^a-z]|$)`).test(lower)) {
          bestCountry = c;
          bestCLen = a.length;
        }
      } else if (lower.includes(a)) {
        bestCountry = c;
        bestCLen = a.length;
      }
    }
  }
  if (bestCountry) {
    return {
      cityZh: null,
      cityEn: null,
      region: null,
      country: bestCountry.en,
      countryCode: bestCountry.code,
      countryZh: bestCountry.zh,
      countryEn: bestCountry.en,
      continent: bestCountry.continent,
      lat: null,
      lng: null,
      confidence: 0.4,
    };
  }
  // 4) Venue-name inference: many sources publish only the venue ("Columbia University",
  //    "Michigan State University", "University of Delaware"). Map well-known institutions to
  //    their city as a LOW-confidence guess (still beats "unknown" for facets).
  const venue = inferFromVenue(lower);
  if (venue) return venue;

  return null;
}

// VENUE_INFERENCE_DONE
interface VenueRule { re: RegExp; cityEn: string; confidence: number }
const VENUE_RULES: VenueRule[] = [
  { re: /columbia university|barnard college|nyu|new york university|nyc|brooklyn|manhattan|queens college|cornell tech|fordham/, cityEn: "New York", confidence: 0.6 },
  { re: /university of pennsylvania|\bupenn\b|pennovation|drexel|temple university|philadelphia|\bphila\b/, cityEn: "Philadelphia", confidence: 0.62 },
  { re: /university of delaware|\budel\b|newark,? delaware/, cityEn: "Newark", confidence: 0.55 },
  { re: /kent state/, cityEn: "Columbus", confidence: 0.5 },
  { re: /michigan state|\bmsu\b|lansing|east lansing/, cityEn: "Ann Arbor", confidence: 0.55 },
  { re: /university of manitoba|winnipeg/, cityEn: "Winnipeg", confidence: 0.7 },
  { re: /howard university|george washington university|georgetown university|american university|washington,? d\.?c/, cityEn: "Washington, DC", confidence: 0.66 },
  { re: /university of maryland|college park|johns hopkins/, cityEn: "Baltimore", confidence: 0.55 },
  { re: /virginia tech|virginia tech|\buva\b|university of virginia|northern virginia community college|george mason/, cityEn: "Richmond", confidence: 0.5 },
  { re: /florida gulf coast|\bfgcu\b|university of central florida|\bucf\b|full sail/, cityEn: "Orlando", confidence: 0.6 },
  { re: /lsu|louisiana state|baton rouge|tulane|new orleans/, cityEn: "New Orleans", confidence: 0.6 },
  { re: /stevens institute|hoboken|\bsit\b/, cityEn: "Newark", confidence: 0.55 },
  { re: /silicon valley|stanford|santa clara university|\bsjsu\b|san jose state|basis independent silicon valley/, cityEn: "San Jose", confidence: 0.6 },
  { re: /arcadia|pasadena|caltech|\busc\b|university of southern california|\bucla\b/, cityEn: "Los Angeles", confidence: 0.55 },
  { re: /unc pembroke|chapel hill|duke university|nc state|raleigh/, cityEn: "Raleigh", confidence: 0.55 },
  { re: /vanderbilt|nashville/, cityEn: "Nashville", confidence: 0.65 },
  { re: /case western|\bcwru\b|cleveland/, cityEn: "Cleveland", confidence: 0.65 },
  { re: /amherst college|umass|smith college|mount holyoke/, cityEn: "Amherst", confidence: 0.6 },
  { re: /university of sheffield|sheffield|leeds|manchester|york,? uk/, cityEn: "London", confidence: 0.45 },
  { re: /wellesley|babson|boston college|northeastern university|mit\b|harvard/, cityEn: "Boston", confidence: 0.6 },
  { re: /rutgers|princeton|bergen county academies|tcnj|the college of new jersey|stevens/, cityEn: "Princeton", confidence: 0.5 },
  { re: /university of illinois|uiuc|champaign|urbana/, cityEn: "Champaign", confidence: 0.65 },
  { re: /university of waterloo|wilfrid laurier|kitchener/, cityEn: "Waterloo", confidence: 0.68 },
  { re: /university of toronto|ryerson|york university|\bu of t\b|utsg/, cityEn: "Toronto", confidence: 0.65 },
  { re: /university of british columbia|\bubc\b|sfu|simon fraser/, cityEn: "Vancouver", confidence: 0.68 },
  { re: /mcgill|concordia university|université de montréal|polytechnique/, cityEn: "Montreal", confidence: 0.65 },
  { re: /university of michigan|ann arbor/, cityEn: "Ann Arbor", confidence: 0.68 },
  { re: /university of wisconsin|madison/, cityEn: "Madison", confidence: 0.65 },
  { re: /purdue|west lafayette/, cityEn: "West Lafayette", confidence: 0.7 },
  { re: /georgia tech|\bgatech\b|atlanta/, cityEn: "Atlanta", confidence: 0.65 },
  { re: /university of texas|ut austin|austin/, cityEn: "Austin", confidence: 0.62 },
  { re: /rice university|houston/, cityEn: "Houston", confidence: 0.6 },
  { re: /arizona state|\basu\b|tempe|phoenix/, cityEn: "Phoenix", confidence: 0.6 },
  { re: /university of utah|salt lake/, cityEn: "Salt Lake City", confidence: 0.65 },
  { re: /university of colorado|boulder|denver/, cityEn: "Denver", confidence: 0.55 },
  { re: /university of washington|uw seattle|seattle/, cityEn: "Seattle", confidence: 0.62 },
  { re: /oregon state|university of oregon|portland/, cityEn: "Seattle", confidence: 0.45 },
  { re: /carnegie mellon|\bcmu\b|pittsburgh/, cityEn: "Pittsburgh", confidence: 0.7 },
  { re: /university of north carolina|nc state/, cityEn: "Raleigh", confidence: 0.6 },
  { re: /university of minnesota|minneapolis/, cityEn: "Minneapolis", confidence: 0.68 },
  { re: /national university of singapore|\bnus\b|nanyang|\bntu\b/, cityEn: "Singapore", confidence: 0.7 },
  { re: /university of hong kong|\bhku\b|hkust|chinese university of hong kong|cuhk/, cityEn: "Hong Kong", confidence: 0.72 },
  { re: /tsinghua|peking university|beihang|北京/, cityEn: "Beijing", confidence: 0.6 },
  { re: /fudan|shanghai jiao|tongji|上海/, cityEn: "Shanghai", confidence: 0.6 },
  { re: /zhejiang university|浙江大学|杭州/, cityEn: "Hangzhou", confidence: 0.6 },
  { re: /indian institute of technology|\biit\b|\bnit\b|nit trichy|nit surathkal|vit university|\bvit\b|srm university|srmist|anna university|amrita|psg college|kct\b/, cityEn: "Chennai", confidence: 0.45 },
  { re: /bharat|bhubaneswar|kiit|outr/, cityEn: "Bhubaneswar", confidence: 0.6 },
];

function inferFromVenue(lower: string): GeoHit | null {
  let best: VenueRule | null = null;
  let bestLen = 0;
  for (const rule of VENUE_RULES) {
    const m = lower.match(rule.re);
    if (!m) continue;
    // Use the *matched text length* as the specificity proxy: "university of delaware" beats "newark".
    const city = CITY_BY_EN.get(rule.cityEn.toLowerCase());
    if (city && m[0].length > bestLen) {
      best = rule;
      bestLen = m[0].length;
    }
  }
  if (!best) return null;
  const city = CITY_BY_EN.get(best.cityEn.toLowerCase());
  if (!city) return null;
  const h = hitFromCity(city, best.confidence);
  return { ...h, confidence: Math.min(h.confidence, best.confidence) };
}

export function countryByCode(code: string | null | undefined): CountryInfo | null {
  if (!code) return null;
  return COUNTRY_BY_CODE[code.toUpperCase()] ?? null;
}

export function cityByEn(name: string | null | undefined): CityInfo | null {
  if (!name) return null;
  return CITY_BY_EN.get(name.trim().toLowerCase()) ?? null;
}

export function findCity(zhOrEn: string): CityInfo | null {
  const key = zhOrEn.trim().toLowerCase();
  return CITY_BY_ALIAS.get(key) ?? CITY_BY_EN.get(key) ?? null;
}

export function continentForCountry(code: string | null | undefined): Continent | null {
  const c = countryByCode(code);
  return c ? c.continent : null;
}

function isAsciiWord(s: string): boolean {
  return /^[\x00-\x7f]+$/.test(s) && /^[a-z0-9 .'-]+$/.test(s);
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
