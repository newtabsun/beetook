import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BEE_TOOK_GUIDE_SECTIONS,
  type BeeTookCategoryId,
} from '../data/beeTookGuide';
import type { AiHostLanguage, AiHostUser } from '../types';
import {
  BookOpenIcon,
  ChevronDownIcon,
  CloseIcon,
  MonitorIcon,
  SearchIcon,
} from './Icons';

interface BeeTookGuideModalProps {
  visible: boolean;
  language: AiHostLanguage;
  user?: AiHostUser | null;
  onClose: () => void;
  onToggleLanguage: () => void;
  onAskTopic: (prompt: string) => void;
  onRequestScreenHelp?: () => void;
}

export const BeeTookGuideModal: React.FC<BeeTookGuideModalProps> = ({
  visible,
  language,
  user,
  onClose,
  onToggleLanguage,
  onAskTopic,
  onRequestScreenHelp,
}) => {
  const isAm = language === 'am';
  const [tab, setTab] = useState<'guide' | 'eligibility'>('guide');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<BeeTookCategoryId | null>('gifts');

  // Prefill strictly from optional user prop (zero hardcoded user values)
  const [followers, setFollowers] = useState(
    typeof user?.followersCount === 'number' ? String(user.followersCount) : ''
  );
  const [views, setViews] = useState(
    typeof user?.totalViews === 'number' ? String(user.totalViews) : ''
  );
  const [partnerLevel, setPartnerLevel] = useState<'none' | 'L1' | 'L2'>(
    user?.partnerLevel === 'L2'
      ? 'L2'
      : user?.partnerLevel === 'L1'
      ? 'L1'
      : 'none'
  );
  const [isVip, setIsVip] = useState(Boolean(user?.isVip));

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return BEE_TOOK_GUIDE_SECTIONS;
    return BEE_TOOK_GUIDE_SECTIONS.filter((sec) => {
      const hay = [
        sec.titleAm,
        sec.titleEn,
        sec.badgeAm,
        sec.badgeEn,
        ...sec.pointsAm,
        ...sec.pointsEn,
        ...sec.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [search]);

  const followersNum = Math.max(0, Number(followers) || 0);
  const viewsNum = Math.max(0, Number(views) || 0);
  const liveUnlocked = followersNum >= 1000 || isVip;
  const creatorRewardsUnlocked =
    followersNum >= 10000 && viewsNum >= 100000 && partnerLevel === 'L2';

  const fmt = (n: number) => n.toLocaleString('en-US');

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <BookOpenIcon size={18} color="#fcd34d" />
              </View>
              <View>
                <Text style={styles.headerTitle}>
                  {isAm ? 'የ Bee Took መመሪያ' : 'Bee Took Guide'}
                </Text>
                <Text style={styles.headerSub}>
                  {isAm ? 'ፈጣን መረጃ እና ብቁነት' : 'Quick rules & eligibility'}
                </Text>
              </View>
            </View>
            <View style={styles.headerRight}>
              <Pressable onPress={onToggleLanguage} style={styles.langBtn}>
                <Text style={styles.langBtnText}>{isAm ? 'EN' : 'አማ'}</Text>
              </Pressable>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <CloseIcon size={20} color="#e5e7eb" />
              </Pressable>
            </View>
          </View>

          {/* Tabs */}
          <View style={styles.tabs}>
            <Pressable
              onPress={() => setTab('guide')}
              style={[styles.tabBtn, tab === 'guide' && styles.tabBtnActive]}
            >
              <Text
                style={[styles.tabText, tab === 'guide' && styles.tabTextActive]}
              >
                {isAm ? 'መመሪያ ዝርዝር' : 'Guide Topics'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTab('eligibility')}
              style={[
                styles.tabBtn,
                tab === 'eligibility' && styles.tabBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  tab === 'eligibility' && styles.tabTextActive,
                ]}
              >
                {isAm ? 'ብቁነት አረጋግጥ' : 'Eligibility'}
              </Text>
            </Pressable>
          </View>

          {/* Content */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {tab === 'guide' ? (
              <>
                <View style={styles.searchWrap}>
                  <SearchIcon size={15} color="rgba(255,255,255,0.45)" />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder={
                      isAm
                        ? 'ርዕስ ይፈልጉ (VIP, Live, Partner...)'
                        : 'Search (VIP, Live, Partner...)'
                    }
                    placeholderTextColor="rgba(255,255,255,0.4)"
                    style={styles.searchInput}
                  />
                </View>

                {filteredSections.map((sec) => {
                  const isOpen =
                    expandedId === sec.id || search.trim().length > 0;
                  const pts = isAm ? sec.pointsAm : sec.pointsEn;
                  const note = isAm ? sec.noteAm : sec.noteEn;

                  return (
                    <View
                      key={sec.id}
                      style={[styles.card, isOpen && styles.cardOpen]}
                    >
                      <Pressable
                        onPress={() =>
                          setExpandedId((prev) =>
                            prev === sec.id ? null : sec.id
                          )
                        }
                        style={styles.cardHeader}
                      >
                        <View style={styles.cardTitleWrap}>
                          <Text style={styles.cardTitle}>
                            {isAm ? sec.titleAm : sec.titleEn}
                          </Text>
                          <Text style={styles.cardBadge}>
                            {isAm ? sec.badgeAm : sec.badgeEn}
                          </Text>
                        </View>
                        <ChevronDownIcon
                          size={18}
                          color={isOpen ? '#fcd34d' : 'rgba(255,255,255,0.5)'}
                        />
                      </Pressable>

                      {isOpen && (
                        <View style={styles.cardBody}>
                          {pts.map((pt, i) => (
                            <View key={i} style={styles.pointRow}>
                              <View style={styles.bullet} />
                              <Text style={styles.pointText}>{pt}</Text>
                            </View>
                          ))}
                          {note ? (
                            <View style={styles.noteBox}>
                              <Text style={styles.noteText}>{note}</Text>
                            </View>
                          ) : null}
                          <Pressable
                            onPress={() => {
                              onAskTopic(isAm ? sec.askPromptAm : sec.askPromptEn);
                              onClose();
                            }}
                            style={styles.askBtn}
                          >
                            <Text style={styles.askBtnText}>
                              {isAm ? 'ደሱ በድምፅ ያብራራልኝ' : 'Ask Desu Aloud'}
                            </Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })}
              </>
            ) : (
              <View style={styles.eligWrap}>
                <Text style={styles.eligIntro}>
                  {isAm
                    ? 'ቁጥሮችዎን በማስገባት የትኞቹን የ Bee Took ገቢ አማራጮች መክፈት እንደሚችሉ ያረጋግጡ።'
                    : 'Enter your stats to check which Bee Took earning perks you unlock.'}
                </Text>

                <View style={styles.rowInputs}>
                  <View style={styles.fieldCol}>
                    <Text style={styles.fieldLabel}>
                      {isAm ? 'ተከታዮች' : 'Followers'}
                    </Text>
                    <TextInput
                      value={followers}
                      onChangeText={setFollowers}
                      keyboardType="numeric"
                      placeholder="0"
                      placeholderTextColor="rgba(255,255,255,0.35)"
                      style={styles.numInput}
                    />
                  </View>
                  <View style={styles.fieldCol}>
                    <Text style={styles.fieldLabel}>
                      {isAm ? 'አጠቃላይ እይታ' : 'Total Views'}
                    </Text>
                    <TextInput
                      value={views}
                      onChangeText={setViews}
                      keyboardType="numeric"
                      placeholder="0"
                      placeholderTextColor="rgba(255,255,255,0.35)"
                      style={styles.numInput}
                    />
                  </View>
                </View>

                <Text style={styles.fieldLabel}>
                  {isAm ? 'የ Partner ደረጃ' : 'Partner Level'}
                </Text>
                <View style={styles.levelRow}>
                  {(['none', 'L1', 'L2'] as const).map((lvl) => (
                    <Pressable
                      key={lvl}
                      onPress={() => setPartnerLevel(lvl)}
                      style={[
                        styles.levelBtn,
                        partnerLevel === lvl && styles.levelBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.levelText,
                          partnerLevel === lvl && styles.levelTextActive,
                        ]}
                      >
                        {lvl === 'none'
                          ? isAm
                            ? 'የለኝም'
                            : 'None'
                          : lvl === 'L2'
                          ? 'L2+'
                          : 'L1'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Pressable
                  onPress={() => setIsVip((v) => !v)}
                  style={[styles.vipToggle, isVip && styles.vipToggleOn]}
                >
                  <Text style={styles.vipToggleLabel}>
                    {isAm
                      ? 'የ VIP አባል ነኝ (12,500 ኮይን/ወር)'
                      : 'VIP Member (12,500 coins/mo)'}
                  </Text>
                  <Text
                    style={[
                      styles.vipStatus,
                      { color: isVip ? '#34d399' : 'rgba(255,255,255,0.45)' },
                    ]}
                  >
                    {isVip ? (isAm ? 'አዎ' : 'ON') : isAm ? 'አይ' : 'OFF'}
                  </Text>
                </Pressable>

                <View style={styles.resultBox}>
                  <View style={styles.resultItem}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: liveUnlocked ? '#34d399' : '#4b5563' },
                      ]}
                    />
                    <View style={styles.resultCopy}>
                      <Text style={styles.resultTitle}>
                        {isAm ? 'Live መግባት & Joining Fee' : 'Live & Joining Fee'}
                      </Text>
                      <Text style={styles.resultSub}>
                        {liveUnlocked
                          ? isAm
                            ? 'ተከፍቷል — አሁን Live መግባት ይችላሉ።'
                            : 'Unlocked — you can go Live now.'
                          : isAm
                          ? `${fmt(Math.max(0, 1000 - followersNum))} ተከታይ ወይም VIP ያስፈልጋል።`
                          : `Need ${fmt(Math.max(0, 1000 - followersNum))} more followers or VIP.`}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.resultItem}>
                    <View
                      style={[
                        styles.dot,
                        {
                          backgroundColor: creatorRewardsUnlocked
                            ? '#34d399'
                            : '#4b5563',
                        },
                      ]}
                    />
                    <View style={styles.resultCopy}>
                      <Text style={styles.resultTitle}>
                        {isAm ? 'Creator Rewards' : 'Creator Rewards'}
                      </Text>
                      <Text style={styles.resultSub}>
                        {creatorRewardsUnlocked
                          ? isAm
                            ? 'ብቁ ነዎት! ፕሮፋይል → ☰ → Creators Reward → ON'
                            : 'Eligible! Profile → ☰ → Creators Reward → ON'
                          : isAm
                          ? '10,000 ተከታይ + 100,000 እይታ + L2 Partner ያስፈልጋል።'
                          : 'Requires 10,000 followers + 100,000 views + L2 Partner.'}
                      </Text>
                    </View>
                  </View>
                </View>

                <Pressable
                  onPress={() => {
                    const prompt = isAm
                      ? `በ Bee Took ላይ ${fmt(followersNum)} ተከታይ፣ ${fmt(
                          viewsNum
                        )} እይታ፣ Partner ${
                          partnerLevel === 'none' ? 'የለኝም' : partnerLevel
                        } እና VIP ${
                          isVip ? 'አለኝ' : 'የለኝም'
                        }። ገቢዬን በፍጥነት ለማሳደግ ቀጥሎ ምን ላድርግ?`
                      : `On Bee Took I have ${fmt(followersNum)} followers, ${fmt(
                          viewsNum
                        )} views, Partner ${partnerLevel}, VIP ${
                          isVip ? 'ON' : 'OFF'
                        }. What should I do next to grow fastest?`;
                    onAskTopic(prompt);
                    onClose();
                  }}
                  style={styles.adviceBtn}
                >
                  <Text style={styles.adviceBtnText}>
                    {isAm ? 'ከደሱ የግል ምክር አግኝ' : 'Get Advice from Desu'}
                  </Text>
                </Pressable>
              </View>
            )}
          </ScrollView>

          {onRequestScreenHelp && (
            <View style={styles.footer}>
              <Pressable
                onPress={() => {
                  onClose();
                  onRequestScreenHelp();
                }}
                style={styles.screenFooterBtn}
              >
                <MonitorIcon size={16} color="#fcd34d" />
                <Text style={styles.screenFooterText}>
                  {isAm
                    ? 'ስክሪን አሳይተው የ Bee Took እርዳታ ያግኙ'
                    : 'Share screen for Bee Took help'}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  sheet: {
    width: '90%',
    maxWidth: 370,
    height: '100%',
    backgroundColor: '#101114',
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(251,191,36,0.22)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(245,158,11,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  headerSub: {
    color: 'rgba(255,255,255,0.58)',
    fontSize: 11,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  langBtnText: {
    color: '#fde68a',
    fontSize: 11,
    fontWeight: '700',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    flexDirection: 'row',
    margin: 14,
    padding: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#f59e0b',
  },
  tabText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#121214',
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 20,
    gap: 10,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  searchInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 13,
    paddingVertical: 10,
  },
  card: {
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  cardOpen: {
    borderColor: 'rgba(251,191,36,0.35)',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 13,
    gap: 10,
  },
  cardTitleWrap: {
    flex: 1,
  },
  cardTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  cardBadge: {
    color: '#fcd34d',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  cardBody: {
    paddingHorizontal: 13,
    paddingBottom: 13,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    gap: 7,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  bullet: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#fbbf24',
    marginTop: 7,
  },
  pointText: {
    flex: 1,
    color: 'rgba(255,255,255,0.82)',
    fontSize: 12,
    lineHeight: 18,
  },
  noteBox: {
    backgroundColor: 'rgba(245,158,11,0.12)',
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.22)',
  },
  noteText: {
    color: '#fde68a',
    fontSize: 11,
    lineHeight: 16,
  },
  askBtn: {
    marginTop: 4,
    backgroundColor: 'rgba(245,158,11,0.2)',
    borderRadius: 11,
    paddingVertical: 9,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(251,191,36,0.3)',
  },
  askBtnText: {
    color: '#fde68a',
    fontSize: 12,
    fontWeight: '700',
  },
  eligWrap: {
    gap: 12,
  },
  eligIntro: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    lineHeight: 18,
  },
  rowInputs: {
    flexDirection: 'row',
    gap: 10,
  },
  fieldCol: {
    flex: 1,
  },
  fieldLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 6,
  },
  numInput: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#ffffff',
    fontSize: 14,
  },
  levelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  levelBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
  },
  levelBtnActive: {
    backgroundColor: 'rgba(245,158,11,0.2)',
    borderColor: '#fbbf24',
  },
  levelText: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontWeight: '600',
  },
  levelTextActive: {
    color: '#fde68a',
  },
  vipToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  vipToggleOn: {
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderColor: 'rgba(251,191,36,0.45)',
  },
  vipToggleLabel: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  vipStatus: {
    fontSize: 11,
    fontWeight: '700',
  },
  resultBox: {
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    gap: 10,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 4,
  },
  resultCopy: {
    flex: 1,
  },
  resultTitle: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  resultSub: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
  adviceBtn: {
    backgroundColor: '#f59e0b',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  adviceBtnText: {
    color: '#121214',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  screenFooterBtn: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  screenFooterText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
});
