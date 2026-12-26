export type BeeTookCategoryId =
  | 'gifts'
  | 'partner'
  | 'live'
  | 'groups'
  | 'creator_rewards'
  | 'boost'
  | 'vip';

export interface BeeTookGuideSection {
  id: BeeTookCategoryId;
  titleAm: string;
  titleEn: string;
  badgeAm: string;
  badgeEn: string;
  pointsAm: string[];
  pointsEn: string[];
  noteAm?: string;
  noteEn?: string;
  askPromptAm: string;
  askPromptEn: string;
  keywords: string[];
}

export const BEE_TOOK_GUIDE_SECTIONS: BeeTookGuideSection[] = [
  {
    id: 'gifts',
    titleAm: 'ስጦታዎችን ከአድናቂዎች መቀበል',
    titleEn: 'Receive Gifts from Fans',
    badgeAm: 'አጫጭር ቪዲዮ & Live',
    badgeEn: 'Videos & Live',
    pointsAm: [
      'አጫጭር ቪዲዮ ሲለቁ አድናቂዎች የስጦታ ሳጥኑን በመክፈት የፈለጉትን ያህል ስጦታ መላክ ይችላሉ።',
      'በቀጥታ ስርጭት (Live) ላይ ጠቃሚ ሀሳቦች ወይም መዝናኛ ይዘው ሲቀርቡ ተመልካቾች ስጦታ ይልካሉ።',
      'ሌሎች ተከታይ እንዲያፈሩና Bee Took ን በአግባቡ እንዲጠቀሙ በLive በማስተማር ስጦታ ማግኘት ይችላሉ።',
      'በቀጥታ ስርጭት ላይ አስደሳች ጨዋታዎችን በመጫወት ከደጋፊዎች ስጦታና የድጋፍ ስጦታዎችን ያግኙ።',
    ],
    pointsEn: [
      'On short videos, fans open the gift box and send as many gifts as they wish — post helpful videos consistently.',
      'During Live streams, sharing valuable ideas or entertainment invites viewers to send gifts.',
      'Teach viewers how to grow followers and use Bee Took properly on Live to earn gifts.',
      'Play fun interactive games on Live to receive gifts and support gifts from supporters.',
    ],
    askPromptAm: 'በ Bee Took ላይ ከአጫጭር ቪዲዮ እና ከ Live ብዙ ስጦታ እንዴት ማግኘት እንደምችል በአጭሩ ምከረኝ።',
    askPromptEn: 'Give me concise tips on getting more gifts from short videos and Live streams on Bee Took.',
    keywords: ['gift', 'gifts', 'ስጦታ', 'አድናቂ', 'game', 'ጨዋታ', 'video', 'live', 'ድጋፍ'],
  },
  {
    id: 'partner',
    titleAm: 'Partner ፕሮግራም',
    titleEn: 'Partner Program',
    badgeAm: '3% – 12% ኮሚሽን',
    badgeEn: '3% – 12% Commission',
    pointsAm: [
      'የጋበዘዎትን ሰው ቪዲዮ ወይም Live ከፍተው Partner የሚለውን ይንኩ።',
      'ሌሎች ተጠቃሚዎች በእርስዎ ስር Partner እንዲሆኑ በመጋበዝ ገቢ ያግኙ።',
      'የኮሚሽን መጠን እንደ ደረጃዎ ከ 3% እስከ 12% ይደርሳል።',
      'My partners ላይ በመግባት ደረጃዎንና ሙሉ የ Partner ሁኔታዎን ይከታተሉ።',
    ],
    pointsEn: [
      'Open a video or live of the person who invited you and tap Partner.',
      'Invite other users to join as Partners under you to earn commission income.',
      'Commission ranges from 3% to 12% depending on your Partner level.',
      'Open "My partners" to check your level and track full Partner activity.',
    ],
    askPromptAm: 'የ Bee Took Partner ፕሮግራም እና 3%–12% ኮሚሽን እንዴት እንደሚሰራ በግልፅ አብራራልኝ።',
    askPromptEn: 'Explain how the Bee Took Partner program and 3%–12% commission work.',
    keywords: ['partner', 'commission', 'ኮሚሽን', 'my partners', 'invite', 'ደረጃ', 'l2', '3%', '12%'],
  },
  {
    id: 'live',
    titleAm: 'Live መግቢያና Joining Fee',
    titleEn: 'Live Access & Joining Fee',
    badgeAm: '1,000+ ተከታይ ወይም VIP',
    badgeEn: '1,000+ Followers or VIP',
    pointsAm: [
      'Live ለመግባት ቢያንስ 1,000 ተከታይ ያስፈልጋል — ወይም የ VIP አባል ከሆኑ ከዜሮ ተከታይ ጀምሮ Live መግባት ይቻላል።',
      'ታዋቂ ከሆኑ በኋላ ጥራት ያላቸው ተመልካቾች ብቻ በክፍያ እንዲገቡ ማድረግ ይችላሉ።',
      'Live ከመጀመርዎ በፊት Joining Fee ቅንብርን ON ያድርጉ።',
      'የሚፈልጉትን የኮይን መጠን ይሙሉ፤ ያን መጠን ለመክፈል ፈቃደኛ የሆኑ ብቻ ይመለከቱዎታል።',
    ],
    pointsEn: [
      'Going Live requires at least 1,000 followers — OR a VIP membership (allows Live even with 0 followers).',
      'Once popular, restrict Live streams to paying viewers only.',
      'Before starting Live, switch "joining fee" ON.',
      'Enter your chosen coin amount; only viewers willing to pay that amount can watch.',
    ],
    askPromptAm: 'በ Bee Took Live ለመግባት ምን ያስፈልጋል? Joining Fee ደግሞ እንዴት ON አደርጋለሁ?',
    askPromptEn: 'What do I need to go Live on Bee Took, and how do I turn on Joining Fee?',
    keywords: ['live', '1000', '1,000', 'joining fee', 'fee', 'ክፍያ', 'coin', 'ኮይን', 'ቀጥታ', 'vip'],
  },
  {
    id: 'groups',
    titleAm: 'የቡድን ገቢ',
    titleEn: 'Group Earnings',
    badgeAm: 'Group Settings',
    badgeEn: 'Group Settings',
    pointsAm: [
      'የራስዎን ቡድን ይክፈቱና (ለ VIP አባላት ብቻ) ጠቃሚ ይዘቶችን ይልቀቁ።',
      'ለመግቢያ፣ ለጽሑፍ፣ ለፎቶ ወይም ለድምፅ መልዕክት የኮይን ክፍያ ማስቀመጥ ይችላሉ።',
      'ይህን ለማስተካከል የቡድንዎን Settings (Group Settings) ውስጥ ይግቡ።',
    ],
    pointsEn: [
      'Create your own group (VIP members only) and share helpful content.',
      'Set a coin fee for joining, text, photo or voice messages.',
      'Configure this directly inside your Group Settings.',
    ],
    askPromptAm: 'በ Bee Took የቡድን ገቢ እንዴት ማዘጋጀት እና አባላት ስጦታ ሰጥተው እንዲገቡ ማድረግ እችላለሁ?',
    askPromptEn: 'How can I earn from a Bee Took group and set a joining fee?',
    keywords: ['group', 'ቡድን', 'setting', 'settings', 'gift', 'ስጦታ', 'ገቢ'],
  },
  {
    id: 'creator_rewards',
    titleAm: 'Creator Rewards ፕሮግራም',
    titleEn: 'Creator Rewards Program',
    badgeAm: '10K • 100K • L2',
    badgeEn: '10K • 100K • L2',
    pointsAm: [
      'ፕሮፋይል → በስተቀኝ ያለውን 3 ሰረዝ (☰) → Creator Rewards → ON ያድርጉ።',
      'ቢያንስ 10,000 ተከታዮች ያስፈልጋሉ።',
      'ቢያንስ 100,000 አጠቃላይ የቪዲዮ እይታዎች ያስፈልጋሉ።',
      'ቢያንስ L2 የ Partners ደረጃ ያስፈልጋል።',
      'ON ከሆነ በኋላ በኦሪጅናል ቪዲዮዎችዎ ላይ የሚገኙ እውነተኛ እይታዎችና ላይኮች ይቆጠራሉ። ኮይኑ በቀን አንዴ ወደ Earnings ይገባል፤ መጠኑ ይለያያል፣ ዋስትናም የለውም።',
    ],
    pointsEn: [
      'Go to Profile → top-right 3-line menu (☰) → Creator Rewards → toggle ON.',
      'Minimum 10,000 followers required.',
      'Minimum 100,000 total video views required.',
      'Minimum L2 Partner level required.',
      'While it is ON, genuine views and likes on your original videos count. Coins reach Earnings once a day; the amount varies and is not guaranteed.',
    ],
    noteAm: 'ማሳሰቢያ፦ ቪዲዮዎችዎ ትክክለኛ የእርስዎና የ Bee Took ህግን ያከበሩ መሆን አለባቸው።',
    noteEn: 'Note: Videos must be original (your own) and comply with Bee Took rules.',
    askPromptAm: 'የ Creator Rewards ፕሮግራምን እንዴት ON ማድረግ እና ቅድመ ሁኔታዎቹን ማሟላት እችላለሁ?',
    askPromptEn: 'How do I activate Creator Rewards on Bee Took and meet the eligibility rules?',
    keywords: ['creator', 'reward', 'rewards', '10000', '10,000', '100000', '100,000', 'l2', 'engagement', 'like', 'comment'],
  },
  {
    id: 'boost',
    titleAm: 'አጫጭር ቪዲዮ Boost',
    titleEn: 'Video Boost & Promotion',
    badgeAm: 'ተመጣጣኝ ዋጋ',
    badgeEn: 'Affordable Reach',
    pointsAm: [
      'አጫጭር ቪዲዮዎችዎን በተመጣጣኝ ዋጋ Boost ማድረግ ይችላሉ።',
      'ምርትና አገልግሎትዎን ለብዙ ተጠቃሚዎች በማስተዋወቅ የተሻለ ገበያ ይፍጠሩ።',
    ],
    pointsEn: [
      'Share → Boost video: 500 views cost 250 coins, 1,000 views 500 coins.',
      'Promote products and services effectively to build stronger sales and market reach.',
    ],
    askPromptAm: 'የ Bee Took ቪዲዮ Boost እንዴት ለንግዴ ወይም ለምርቴ ማስታወቂያ መጠቀም እችላለሁ?',
    askPromptEn: 'How can I use Bee Took video Boost to promote my product or service?',
    keywords: ['boost', 'promote', 'ad', 'ads', 'ማስታወቂያ', 'ገበያ', 'ምርት'],
  },
  {
    id: 'vip',
    titleAm: 'የ VIP አባልነት ጥቅሞች',
    titleEn: 'VIP Membership Benefits',
    badgeAm: '12,500 ኮይን / ወር',
    badgeEn: '12,500 Coins / mo',
    pointsAm: [
      'ወርሃዊ ዋጋ፦ 12,500 ኮይን።',
      '✅ Live access — ከዜሮ ተከታይ ቢሆንም Live መግባት።',
      '✅ Create groups — የራስዎን ቡድን መፍጠር።',
      '✅ Colored text — በአስተያየት፣ bio እና በየትኛውም ቦታ በቀለም መፃፍ።',
      '✅ Premium badge — ልዩ የ VIP ባጅ።',
      '✅ Profile ring — ልዩ የፕሮፋይል ቀለበት።',
    ],
    pointsEn: [
      'Monthly cost: 12,500 coins.',
      '✅ Live access — go Live even with 0 followers.',
      '✅ Create groups — create your own groups.',
      '✅ Colored text — write in color in comments, bio, and anywhere.',
      '✅ Premium badge — exclusive VIP badge.',
      '✅ Profile ring — glowing VIP profile ring.',
    ],
    askPromptAm: 'የ Bee Took VIP አባልነት ዋጋና 5ቱን ጥቅሞች በአጭሩ ንገረኝ።',
    askPromptEn: 'Tell me the cost and all 5 benefits of Bee Took VIP membership.',
    keywords: ['vip', '12500', '12,500', 'badge', 'ring', 'colored', 'ቀለም', 'ባጅ', 'live', 'groups'],
  },
];
