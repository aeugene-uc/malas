import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/home_repository.dart';
import '../../data/unsent_drafts_store.dart';
import '../../model/draft.dart';
import '../../model/home.dart';
import '../../viewmodel/app_shell_view_model.dart';
import '../../viewmodel/beranda_view_model.dart';
import '../../viewmodel/session_view_model.dart';
import '../bicara/bicara_view.dart';
import '../catatan/piutang_utang_view.dart';
import '../draft/draft_view.dart';
import '../foto/foto_view.dart';
import '../format.dart';
import '../ketik/ketik_view.dart';
import '../settings/settings_view.dart';
import '../theme/brand_header.dart';
import '../theme/lip.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';
import '../theme/icons.dart';

/// Spec §6 Beranda, top to bottom: today's Masuk and Keluar with the
/// comparisons, the cards that have something, today's entries, and the
/// three record buttons at thumb height.
class BerandaView extends StatelessWidget {
  const BerandaView({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (context) => BerandaViewModel(
        homeRepository: HomeRepository(context.read<ApiClient>()),
        unsentDraftsStore: context.read<UnsentDraftsStore>(),
      )..load(),
      child: const _BerandaScreen(),
    );
  }
}

class _BerandaScreen extends StatefulWidget {
  const _BerandaScreen();

  @override
  State<_BerandaScreen> createState() => _BerandaScreenState();
}

class _BerandaScreenState extends State<_BerandaScreen> {
  late final AppShellViewModel _appShell;
  late final AppLifecycleListener _lifecycle;

  /// The tab stays alive in the shell's IndexedStack, so a Retur, Bayar or
  /// Hapus made in Catatan only shows once Beranda loads again on opening.
  @override
  void initState() {
    super.initState();
    _appShell = context.read<AppShellViewModel>()
      ..addListener(_reloadWhenOpened);
    // Left open overnight, the app would still call yesterday Hari ini, and
    // Bicara, Foto and Ketik take their date from here.
    _lifecycle = AppLifecycleListener(
      onShow: () => context.read<BerandaViewModel>().load(),
    );
  }

  @override
  void dispose() {
    _appShell.removeListener(_reloadWhenOpened);
    _lifecycle.dispose();
    super.dispose();
  }

  void _reloadWhenOpened() {
    if (_appShell.selectedTab == AppTab.beranda) {
      context.read<BerandaViewModel>().load();
      _runPendingCapture();
    }
  }

  /// Any save ends the guided entry, whichever button made it, and reloads
  /// the tab shown.
  void _onChanged() {
    _appShell.reportEntriesChanged();
    context.read<SessionViewModel?>()?.finishGuidedEntry();
  }

  /// The nav mic's choice (§4.1). Every mode needs the server's business
  /// date, so it waits for /home.
  void _runPendingCapture() {
    final home = context.read<BerandaViewModel>().home;
    if (home == null) return;
    final mode = _appShell.takePendingCapture();
    if (mode == null) return;
    final businessToday = home.today.businessDate;
    switch (mode) {
      case CaptureMode.bicara:
        _readThenOpenDraft(
          context,
          captureRoute: BicaraView.route(),
          businessToday: businessToday,
          onChanged: _onChanged,
        );
      case CaptureMode.foto:
        _readThenOpenDraft(
          context,
          captureRoute: FotoView.route(),
          businessToday: businessToday,
          onChanged: _onChanged,
        );
      case CaptureMode.ketik:
        openKetik(context, businessToday: businessToday, onChanged: _onChanged);
    }
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<BerandaViewModel>();
    final session = context.watch<SessionViewModel?>();
    final isGuidedEntryDue = session?.isGuidedEntryDue ?? false;
    final home = viewModel.home;
    if (home != null) {
      _reopenUnsentDrafts(context, viewModel, home);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _runPendingCapture();
      });
    }
    return Scaffold(
      body: StatusBarBand(
        child: home == null
            ? _FirstLoadState(viewModel: viewModel)
            : RefreshIndicator(
                onRefresh: viewModel.load,
                child: _HomeList(
                  home: home,
                  errorMessage: viewModel.errorMessage,
                  guidedEntry: isGuidedEntryDue
                      ? _GuidedEntryCard(onLewati: session!.finishGuidedEntry)
                      : null,
                ),
              ),
      ),
    );
  }
}

/// Spec §5.7, #25: drafts kept on the phone after a failed Simpan open again
/// on the next app open, with Coba lagi and the keys they were sent with.
void _reopenUnsentDrafts(
  BuildContext context,
  BerandaViewModel viewModel,
  Home home,
) {
  final unsentDrafts = viewModel.takeUnsentDrafts();
  if (unsentDrafts.isEmpty) return;
  WidgetsBinding.instance.addPostFrameCallback((_) {
    if (!context.mounted) return;
    openDraftScreen(
      context,
      drafts: [for (final unsent in unsentDrafts) unsent.draft],
      idempotencyKeys: [
        for (final unsent in unsentDrafts) unsent.idempotencyKey,
      ],
      isUnsent: true,
      businessToday: home.today.businessDate,
      onChanged: viewModel.load,
    );
  });
}

/// Bicara or Foto first, then the draft screen with what it read. Backing
/// out of the capture screen opens nothing.
Future<void> _readThenOpenDraft(
  BuildContext context, {
  required Route<AiReadResult> captureRoute,
  required String businessToday,
  required VoidCallback onChanged,
}) async {
  final readResult = await Navigator.of(context).push(captureRoute);
  if (readResult == null || !context.mounted) return;
  await openDraftScreen(
    context,
    drafts: readResult.drafts,
    warnings: readResult.warnings,
    clarifications: readResult.clarifications,
    businessToday: businessToday,
    onChanged: onChanged,
  );
}

class _FirstLoadState extends StatelessWidget {
  const _FirstLoadState({required this.viewModel});

  final BerandaViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final errorMessage = viewModel.errorMessage;
    if (viewModel.isLoading || errorMessage == null) {
      return const _BerandaSkeleton();
    }
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(errorMessage),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: viewModel.load,
            child: const Text('Coba lagi'),
          ),
        ],
      ),
    );
  }
}

/// DESIGN.md §4.3: page-shaped skeleton matching Beranda's header, summary
/// card, shortcuts and Hari ini rows.
class _BerandaSkeleton extends StatelessWidget {
  const _BerandaSkeleton();

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.paddingOf(context).top;
    final sidePadding = sidePaddingFor(MediaQuery.sizeOf(context).width);
    return ExcludeSemantics(
      child: ListView(
        padding: const EdgeInsets.only(
          bottom: MalasSize.navBar + MalasSpace.s24,
        ),
        children: [
          Stack(
            children: [
              const BrandHeader(title: '', height: _berandaHeaderHeight),
              Padding(
                padding: EdgeInsets.fromLTRB(
                  sidePadding,
                  topInset + _berandaHeaderHeight - _headerOverlap,
                  sidePadding,
                  0,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      height: _skeletonCardHeight,
                      padding: const EdgeInsets.all(MalasSpace.s20),
                      decoration: MalasDecor.card,
                      child: const Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          SkeletonBlock(
                            width: _skeletonLabelWidth,
                            height: MalasSpace.s16,
                            radius: MalasRadius.xs,
                          ),
                          SkeletonBlock(
                            width: _skeletonHeroWidth,
                            height: MalasSpace.s32,
                            radius: MalasRadius.xs,
                          ),
                          SkeletonBlock(
                            width: double.infinity,
                            height: MalasSpace.s16,
                            radius: MalasRadius.xs,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: MalasSpace.s24),
                    Row(
                      children: [
                        for (var i = 0; i < 3; i++)
                          const Expanded(
                            child: Column(
                              children: [
                                SkeletonBlock(
                                  width: _shortcutCircleSize,
                                  height: _shortcutCircleSize,
                                  radius: _shortcutCircleSize / 2,
                                ),
                                SizedBox(height: MalasSpace.s8),
                                SkeletonBlock(
                                  width: _skeletonShortcutLabelWidth,
                                  height: MalasSpace.s12,
                                  radius: MalasRadius.xs,
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: MalasSpace.s24),
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: SkeletonBlock(
                        width: _skeletonSectionTitleWidth,
                        height: MalasSpace.s20,
                        radius: MalasRadius.xs,
                      ),
                    ),
                    const SizedBox(height: MalasSpace.s12),
                    const RowsCard(
                      rows: [
                        _BerandaSkeletonRow(),
                        _BerandaSkeletonRow(),
                        _BerandaSkeletonRow(),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BerandaSkeletonRow extends StatelessWidget {
  const _BerandaSkeletonRow();

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: MalasSize.row),
      child: const Padding(
        padding: EdgeInsets.symmetric(
          vertical: MalasSpace.s16,
          horizontal: MalasSpace.s16,
        ),
        child: Row(
          children: [
            SkeletonBlock(
              width: MalasSize.categoryTile,
              height: MalasSize.categoryTile,
              radius: MalasRadius.sm,
            ),
            SizedBox(width: MalasSpace.s12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SkeletonBlock(
                    width: _skeletonRowTitleWidth,
                    height: MalasSpace.s16,
                    radius: MalasRadius.xs,
                  ),
                  SizedBox(height: MalasSpace.s8),
                  SkeletonBlock(
                    width: _skeletonRowMetaWidth,
                    height: MalasSpace.s12,
                    radius: MalasRadius.xs,
                  ),
                ],
              ),
            ),
            SizedBox(width: MalasSpace.s12),
            SkeletonBlock(
              width: _skeletonRowAmountWidth,
              height: MalasSpace.s16,
              radius: MalasRadius.xs,
            ),
          ],
        ),
      ),
    );
  }
}

class _HomeList extends StatelessWidget {
  const _HomeList({
    required this.home,
    required this.errorMessage,
    required this.guidedEntry,
  });

  final Home home;

  /// From a failed refresh, shown above the last loaded data.
  final String? errorMessage;

  /// Shown first, above the shortcuts, while the guided entry is due.
  final Widget? guidedEntry;

  @override
  Widget build(BuildContext context) {
    final refreshError = errorMessage;
    final cards = home.cards;
    final attentionLines = _attentionLines(cards);
    final topInset = MediaQuery.paddingOf(context).top;
    final sidePadding = sidePaddingFor(MediaQuery.sizeOf(context).width);
    return ListView(
      padding: const EdgeInsets.only(
        bottom: MalasSize.navBar + MalasSpace.s24,
      ),
      children: [
        Stack(
          children: [
            _TodayHeader(today: home.today),
            Padding(
              padding: EdgeInsets.fromLTRB(
                sidePadding,
                topInset + _berandaHeaderHeight - _headerOverlap,
                sidePadding,
                0,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _TodaySummaryCard(
                    today: home.today,
                    comparisons: home.comparisons,
                  ),
                  const SizedBox(height: MalasSpace.s24),
                  if (refreshError != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: MalasSpace.s12),
                      child: Text(
                        refreshError,
                        style: MalasText.bodySecondary.copyWith(
                          color: MalasColors.textError,
                        ),
                      ),
                    ),
                  ?guidedEntry,
                  if (cards.hasOpenBalances || cards.dueToday != null) ...[
                    _Shortcuts(cards: cards),
                    const SizedBox(height: MalasSpace.s24),
                  ],
                  if (home.entries.isNotEmpty) ...[
                    SectionHeader(
                      title: 'Hari ini',
                      trailing: TextButton(
                        onPressed: () => context
                            .read<AppShellViewModel>()
                            .selectTab(AppTab.catatan),
                        style: TextButton.styleFrom(
                          foregroundColor: MalasColors.textBrandDark,
                          textStyle: MalasText.labelChip,
                          padding: const EdgeInsets.symmetric(
                            horizontal: MalasSpace.s8,
                            vertical: MalasSpace.s4,
                          ),
                          minimumSize: Size.zero,
                        ),
                        child: const Text('Lihat semua'),
                      ),
                    ),
                    RowsCard(
                      rows: [
                        for (final entry in home.entries)
                          EntryRowFor(entry: entry),
                      ],
                    ),
                    if (attentionLines.isNotEmpty)
                      const SizedBox(height: MalasSpace.s24),
                  ],
                  for (final attention in attentionLines) ...[
                    _AttentionCard(text: attention),
                    const SizedBox(height: MalasSpace.s12),
                  ],
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Cards that need a look, in the order spec §6 lists them.
List<String> _attentionLines(HomeCards cards) {
  final queuedReads = cards.queuedReads;
  return [
    for (final alert in cards.alerts) alert.message,
    if (cards.missedDays.isNotEmpty)
      'Belum dicatat: ${cards.missedDays.map(formatWeekdayShort).join(', ')}',
    if (queuedReads != null) '$queuedReads menunggu dibaca',
  ];
}

/// Brand header with the store name, today's date, and Pengaturan action.
class _TodayHeader extends StatelessWidget {
  const _TodayHeader({required this.today});

  final DayTotals today;

  @override
  Widget build(BuildContext context) {
    final account = context.watch<SessionViewModel?>()?.account;
    return BrandHeader(
      // Without a session, as in a test that shows Beranda alone, it reads
      // "Beranda".
      title: account?.store.name ?? 'Beranda',
      subtitle: formatEntryDate(today.businessDate),
      height: _berandaHeaderHeight,
      actions: [
        if (account != null)
          IconButton(
            tooltip: 'Pengaturan',
            color: MalasColors.textOnBrand,
            onPressed: () =>
                Navigator.of(context).push(SettingsView.route(account)),
            icon: const Icon(MalasIcons.gear),
          ),
      ],
    );
  }
}

/// GoPay-style white lifted summary card overlapping the brand header bottom:
/// today's Masuk hero, comparison chips, and Keluar row.
class _TodaySummaryCard extends StatelessWidget {
  const _TodaySummaryCard({required this.today, required this.comparisons});

  final DayTotals today;
  final List<Comparison> comparisons;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(MalasSpace.s20),
      decoration: MalasDecor.card,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Masuk hari ini', style: MalasText.bodySecondary),
          const SizedBox(height: MalasSpace.s4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: MoneyText(
              today.masuk,
              size: MoneySize.hero,
              color: MalasColors.textMasuk,
            ),
          ),
          if (comparisons.isNotEmpty) ...[
            const SizedBox(height: MalasSpace.s8),
            Wrap(
              spacing: MalasSpace.s8,
              runSpacing: MalasSpace.s4,
              children: [
                for (final comparison in comparisons)
                  TagChip(
                    '${comparison.label} ${formatRupiah(comparison.masuk)}',
                  ),
              ],
            ),
          ],
          const SizedBox(height: MalasSpace.s16),
          const Divider(),
          const SizedBox(height: MalasSpace.s12),
          Row(
            children: [
              Expanded(
                child: Text('Keluar hari ini', style: MalasText.bodySecondary),
              ),
              MoneyText(
                today.keluar,
                sign: MoneySign.keluar,
                color: MalasColors.textError,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// §3 shortcut row: Piutang, Utang and Jatuh tempo tiles in equal columns.
class _Shortcuts extends StatelessWidget {
  const _Shortcuts({required this.cards});

  final HomeCards cards;

  @override
  Widget build(BuildContext context) {
    final piutang = cards.piutang;
    final utang = cards.utang;
    final dueToday = cards.dueToday;
    // A Bayar made there changes the totals shown here.
    Future<void> openBalances() async {
      final viewModel = context.read<BerandaViewModel>();
      await Navigator.of(context).push(PiutangUtangView.route());
      if (context.mounted) await viewModel.load();
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (piutang != null)
          _ShortcutTile(
            label: 'Piutang',
            value: formatRupiah(piutang),
            icon: MalasIcons.usersThreeFill,
            tone: CategoryTone.minuman,
            onTap: openBalances,
          ),
        if (utang != null)
          _ShortcutTile(
            label: 'Utang',
            value: formatRupiah(utang),
            icon: MalasIcons.handCoinsFill,
            tone: CategoryTone.jeruk,
            onTap: openBalances,
          ),
        if (dueToday != null)
          _ShortcutTile(
            label: 'Jatuh tempo',
            value: '$dueToday hari ini',
            icon: MalasIcons.calendarBlankFill,
            tone: CategoryTone.merah,
            onTap: openBalances,
          ),
      ],
    );
  }
}

class _ShortcutTile extends StatelessWidget {
  const _ShortcutTile({
    required this.label,
    required this.value,
    required this.icon,
    required this.tone,
    required this.onTap,
  });

  final String label;
  final String value;
  final IconData icon;
  final CategoryTone tone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Semantics(
        container: true,
        button: true,
        label: '$label $value',
        excludeSemantics: true,
        child: GestureDetector(
          onTap: onTap,
          behavior: HitTestBehavior.opaque,
          child: Column(
            children: [
              SizedBox(
                width: _shortcutCircleSize,
                child: LipPressable(
                  onPressed: onTap,
                  fill: tone.base,
                  lip: tone.lip,
                  borderRadius: BorderRadius.circular(_shortcutCircleSize / 2),
                  child: SizedBox(
                    height: _shortcutCircleSize,
                    child: Icon(
                      icon,
                      size: _shortcutIconSize,
                      color: MalasColors.iconOnInk,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: MalasSpace.s8),
              Text(
                label,
                textAlign: TextAlign.center,
                style: MalasText.labelChip,
              ),
              Text(
                value,
                textAlign: TextAlign.center,
                style: MalasText.bodySecondary,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// §3 attention card: highlight fill, attention stroke and lip.
class _AttentionCard extends StatelessWidget {
  const _AttentionCard({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minHeight: MalasSize.row),
      padding: const EdgeInsets.symmetric(
        horizontal: MalasSpace.s16,
        vertical: MalasSpace.s12,
      ),
      decoration: BoxDecoration(
        color: MalasColors.bgHighlight,
        borderRadius: BorderRadius.circular(MalasRadius.lg),
        border: Border.all(
          color: MalasColors.borderAttention,
          width: MalasSize.cardStroke,
        ),
      ),
      child: Row(
        children: [
          const Icon(
            MalasIcons.warningFill,
            size: 20,
            color: MalasColors.borderAttentionLip,
          ),
          const SizedBox(width: MalasSpace.s12),
          Expanded(child: Text(text, style: MalasText.bodyStrong)),
        ],
      ),
    );
  }
}

/// #33, usability finding 2: a new owner is walked through one spoken sale,
/// from Bicara to the draft to Beranda. The steps are the second exception to
/// the labels-only rule in `CLAUDE.md`.
const List<String> guidedEntrySteps = [
  'Ketuk Bicara',
  'Ucapkan satu penjualan, misalnya "Jual 2 nasi goreng, 30 ribu"',
  'Cek catatannya, lalu ketuk Simpan',
];

class _GuidedEntryCard extends StatelessWidget {
  const _GuidedEntryCard({required this.onLewati});

  final VoidCallback onLewati;

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 8, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Catat penjualan pertama', style: textTheme.titleMedium),
            const SizedBox(height: 8),
            for (final (index, step) in guidedEntrySteps.indexed)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('${index + 1}. $step'),
              ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: onLewati,
                child: const Text('Lewati'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

const _berandaHeaderHeight = 160.0;
const _headerOverlap = MalasSpace.s40;
const _shortcutCircleSize = 56.0;
const _shortcutIconSize = 26.0;
const _skeletonCardHeight = 120.0;
const _skeletonLabelWidth = 104.0;
const _skeletonHeroWidth = 180.0;
const _skeletonShortcutLabelWidth = 56.0;
const _skeletonSectionTitleWidth = 100.0;
const _skeletonRowTitleWidth = 120.0;
const _skeletonRowMetaWidth = 80.0;
const _skeletonRowAmountWidth = 72.0;
