import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/tanya_repository.dart';
import '../../model/tanya_answer.dart';
import '../../viewmodel/session_view_model.dart';
import '../../viewmodel/tanya_view_model.dart';
import '../first_run/trial_sheet.dart';
import '../theme/brand_header.dart';
import '../theme/icons.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';
import 'tanya_text.dart';

/// Tanya (§7.8): ask in words, get an answer whose numbers come from code.
class TanyaView extends StatelessWidget {
  const TanyaView({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (context) => TanyaViewModel(
        tanyaRepository: TanyaRepository(context.read<ApiClient>()),
      ),
      child: const _TanyaScreen(),
    );
  }
}

class _TanyaScreen extends StatefulWidget {
  const _TanyaScreen();

  @override
  State<_TanyaScreen> createState() => _TanyaScreenState();
}

class _TanyaScreenState extends State<_TanyaScreen> {
  final _questionController = TextEditingController();
  final _scrollController = ScrollController();
  int _lastExchangeCount = 0;
  bool _wasAsking = false;

  @override
  void dispose() {
    _questionController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<TanyaViewModel>();
    if (viewModel.isPlanSheetDue) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _offerPro());
    }
    final exchanges = viewModel.exchanges;
    final isAsking = viewModel.isAsking;
    if (exchanges.length != _lastExchangeCount || isAsking != _wasAsking) {
      _lastExchangeCount = exchanges.length;
      _wasAsking = isAsking;
      if (exchanges.isNotEmpty) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToBottom());
      }
    }
    final screenSize = MediaQuery.sizeOf(context);
    final sidePadding = sidePaddingFor(screenSize.width);
    // A phone on its side has no height to spare: the header would leave the
    // answers a strip, and the selected Tanya tab already names the screen.
    final isShort = screenSize.height < _shortScreenHeight;
    return Scaffold(
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (isShort)
            AnnotatedRegion<SystemUiOverlayStyle>(
              value: SystemUiOverlayStyle.light,
              child: ColoredBox(
                color: MalasColors.bgBrand,
                child: SizedBox(height: MediaQuery.paddingOf(context).top),
              ),
            )
          else
            const BrandHeader(
              title: 'Tanya',
              subtitle: 'Tanya soal usahamu',
              height: _tanyaHeaderHeight,
            ),
          Expanded(
            child: GestureDetector(
              behavior: HitTestBehavior.translucent,
              onTap: () => FocusScope.of(context).unfocus(),
              child: exchanges.isEmpty
                  ? _EmptyState(
                      sidePadding: sidePadding,
                      onSelectQuestion: _sendQuestion,
                    )
                  : ListView.separated(
                      controller: _scrollController,
                      keyboardDismissBehavior:
                          ScrollViewKeyboardDismissBehavior.onDrag,
                      padding: EdgeInsets.fromLTRB(
                        sidePadding,
                        MalasSpace.s12,
                        sidePadding,
                        MalasSpace.s16,
                      ),
                      itemCount: exchanges.length,
                      separatorBuilder: (_, _) =>
                          const SizedBox(height: MalasSpace.s12),
                      itemBuilder: (_, index) =>
                          _ExchangeBubbles(exchange: exchanges[index]),
                    ),
            ),
          ),
          _QuestionComposer(
            controller: _questionController,
            isAsking: isAsking,
            onSend: _sendFromInput,
          ),
        ],
      ),
    );
  }

  void _sendFromInput() {
    if (context.read<TanyaViewModel>().isAsking) return;
    final question = _questionController.text;
    if (question.trim().isEmpty) return;
    _questionController.clear();
    _sendQuestion(question);
  }

  void _sendQuestion(String question) {
    FocusScope.of(context).unfocus();
    context.read<TanyaViewModel>().ask(question);
  }

  void _scrollToBottom() {
    if (!mounted || !_scrollController.hasClients) return;
    final target = _scrollController.position.maxScrollExtent;
    if (MediaQuery.disableAnimationsOf(context)) {
      _scrollController.jumpTo(target);
    } else {
      _scrollController.animateTo(
        target,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOut,
      );
    }
  }

  Future<void> _offerPro() async {
    final viewModel = context.read<TanyaViewModel>();
    if (!viewModel.isPlanSheetDue) return;
    viewModel.planSheetShown();
    final session = context.read<SessionViewModel?>();
    final chosenPlan = await showTrialSheet(
      context,
      title: 'Tanya ada di paket Pro',
    );
    await session?.choosePlan(chosenPlan);
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({
    required this.sidePadding,
    required this.onSelectQuestion,
  });

  final double sidePadding;
  final ValueChanged<String> onSelectQuestion;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: EdgeInsets.fromLTRB(
        sidePadding,
        MalasSpace.s24,
        sidePadding,
        MalasSpace.s24,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: _emptyOuterCircle,
              height: _emptyOuterCircle,
              decoration: const BoxDecoration(
                color: MalasColors.bgBrandSoft,
                shape: BoxShape.circle,
              ),
              alignment: Alignment.center,
              child: Container(
                width: _emptyInnerCircle,
                height: _emptyInnerCircle,
                decoration: const BoxDecoration(
                  color: MalasColors.bgSelected,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: const Icon(
                  MalasIcons.chatCircleTextFill,
                  size: _emptyChatIconSize,
                  color: MalasColors.iconBrand,
                ),
              ),
            ),
          ),
          const SizedBox(height: MalasSpace.s16),
          Text(
            'Mau tahu apa hari ini?',
            textAlign: TextAlign.center,
            style: MalasText.titleSection,
          ),
          const SizedBox(height: MalasSpace.s20),
          for (final (index, question) in _exampleQuestions.indexed) ...[
            if (index > 0) const SizedBox(height: MalasSpace.s12),
            _ExampleQuestionCard(
              question: question,
              onTap: () => onSelectQuestion(question),
            ),
          ],
        ],
      ),
    );
  }
}

class _ExampleQuestionCard extends StatelessWidget {
  const _ExampleQuestionCard({required this.question, required this.onTap});

  final String question;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minHeight: _exampleCardHeight),
      decoration: MalasDecor.card,
      clipBehavior: Clip.antiAlias,
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: MalasSpace.s16,
              vertical: MalasSpace.s12,
            ),
            child: Row(
              children: [
                const Icon(
                  MalasIcons.chatCircleText,
                  size: _exampleIconSize,
                  color: MalasColors.iconBrand,
                ),
                const SizedBox(width: MalasSpace.s12),
                Expanded(child: Text(question, style: MalasText.bodyStrong)),
                const SizedBox(width: MalasSpace.s8),
                const Icon(
                  MalasIcons.caretRight,
                  size: _exampleIconSize,
                  color: MalasColors.textSecondary,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _QuestionComposer extends StatelessWidget {
  const _QuestionComposer({
    required this.controller,
    required this.isAsking,
    required this.onSend,
  });

  final TextEditingController controller;
  final bool isAsking;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    final keyboardInset = MediaQuery.viewInsetsOf(context).bottom;
    final bottomPadding = keyboardInset > 0
        ? MalasSpace.s12
        : MalasSpace.s12 + MalasSize.navBumpRise;
    const fieldBorder = OutlineInputBorder(
      borderRadius: BorderRadius.all(Radius.circular(_inputRadius)),
      borderSide: BorderSide.none,
    );
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: MalasColors.bgSurface,
        border: Border(top: BorderSide(color: MalasColors.borderCardSoft)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.fromLTRB(
            sidePaddingFor(MediaQuery.sizeOf(context).width),
            MalasSpace.s12,
            sidePaddingFor(MediaQuery.sizeOf(context).width),
            bottomPadding,
          ),
          child: Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: MalasSize.touch,
                  child: TextField(
                    controller: controller,
                    textCapitalization: TextCapitalization.sentences,
                    textInputAction: TextInputAction.send,
                    style: MalasText.body,
                    onSubmitted: (_) => onSend(),
                    decoration: InputDecoration(
                      hintText: 'Tanya soal usahamu...',
                      hintStyle: MalasText.body.copyWith(
                        color: MalasColors.textMeta,
                      ),
                      filled: true,
                      fillColor: MalasColors.bgGround,
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: MalasSpace.s20,
                        vertical: MalasSpace.s12,
                      ),
                      border: fieldBorder,
                      enabledBorder: fieldBorder,
                      focusedBorder: fieldBorder,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: MalasSpace.s8),
              Tooltip(
                message: 'Kirim',
                child: Material(
                  color: MalasColors.bgBrand,
                  shape: const CircleBorder(),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: isAsking ? null : onSend,
                    child: SizedBox(
                      width: MalasSize.touch,
                      height: MalasSize.touch,
                      child: Center(
                        child: isAsking
                            ? const SizedBox(
                                width: _spinnerSize,
                                height: _spinnerSize,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: MalasColors.iconOnInk,
                                ),
                              )
                            : const Icon(
                                MalasIcons.paperPlaneRight,
                                size: _sendIconSize,
                                color: MalasColors.iconOnInk,
                              ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ExchangeBubbles extends StatelessWidget {
  const _ExchangeBubbles({required this.exchange});

  final TanyaExchange exchange;

  @override
  Widget build(BuildContext context) {
    final answer = exchange.answer;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: Alignment.centerRight,
          child: Container(
            padding: const EdgeInsets.symmetric(
              horizontal: MalasSpace.s16,
              vertical: MalasSpace.s12,
            ),
            constraints: const BoxConstraints(maxWidth: _maxBubbleWidth),
            decoration: const BoxDecoration(
              color: MalasColors.bgBrand,
              borderRadius: BorderRadius.only(
                topLeft: Radius.circular(_questionRadius),
                topRight: Radius.circular(_questionRadius),
                bottomLeft: Radius.circular(_questionRadius),
                bottomRight: Radius.circular(_questionTailRadius),
              ),
            ),
            child: Text(
              exchange.question,
              style: MalasText.body.copyWith(color: MalasColors.textOnBrand),
            ),
          ),
        ),
        const SizedBox(height: MalasSpace.s12),
        if (exchange.isPending)
          const _AnswerBubble(child: _TypingDots())
        else if (exchange.errorMessage case final message?)
          _AnswerBubble(
            child: Text(
              message,
              style: MalasText.body.copyWith(color: MalasColors.textError),
            ),
          )
        else if (answer != null)
          _AnswerBubble(child: _AnswerContent(answer: answer)),
      ],
    );
  }
}

class _AnswerContent extends StatelessWidget {
  const _AnswerContent({required this.answer});

  final TanyaAnswer answer;

  @override
  Widget build(BuildContext context) {
    final moneyFigures = [
      for (final figure in answer.figures)
        if (figure.isMoney) figure,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(fillAnswer(answer), style: MalasText.body),
        if (moneyFigures.isNotEmpty) ...[
          const SizedBox(height: MalasSpace.s12),
          const Divider(),
          const SizedBox(height: MalasSpace.s8),
          for (final (index, figure) in moneyFigures.indexed) ...[
            if (index > 0) const SizedBox(height: MalasSpace.s8),
            Row(
              children: [
                Expanded(
                  child: Text(figure.label, style: MalasText.bodySecondary),
                ),
                const SizedBox(width: MalasSpace.s12),
                MoneyText(
                  figure.value.round().abs(),
                  sign: figure.value < 0 ? MoneySign.keluar : MoneySign.neutral,
                ),
              ],
            ),
          ],
        ],
        if (answer.daysRecorded case final days?)
          Padding(
            padding: const EdgeInsets.only(top: MalasSpace.s8),
            child: Text('$days hari dicatat', style: MalasText.bodySecondary),
          ),
      ],
    );
  }
}

class _AnswerBubble extends StatelessWidget {
  const _AnswerBubble({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: _maxBubbleWidth),
        child: Container(
          padding: const EdgeInsets.all(MalasSpace.s16),
          decoration: MalasDecor.card,
          child: child,
        ),
      ),
    );
  }
}

/// Three pulsing dots while waiting for the AI reply. Static when
/// [MediaQuery.disableAnimationsOf] is true.
class _TypingDots extends StatefulWidget {
  const _TypingDots();

  @override
  State<_TypingDots> createState() => _TypingDotsState();
}

class _TypingDotsState extends State<_TypingDots>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.stop();
    } else if (!_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final disableAnimations = MediaQuery.disableAnimationsOf(context);
    return Semantics(
      label: 'Sedang menjawab',
      child: AnimatedBuilder(
        animation: _controller,
        builder: (context, _) {
          return Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (var i = 0; i < 3; i++) ...[
                if (i > 0) const SizedBox(width: MalasSpace.s8),
                _dot(index: i, isStatic: disableAnimations),
              ],
            ],
          );
        },
      ),
    );
  }

  Widget _dot({required int index, required bool isStatic}) {
    final phase = (_controller.value * 3 - index) % 3;
    final active = isStatic
        ? 0.6
        : (phase < 1.0 ? 1.0 - (phase - 0.5).abs() : 0.35);
    return Opacity(
      opacity: active.clamp(0.35, 1.0),
      child: Container(
        width: _typingDotSize,
        height: _typingDotSize,
        decoration: const BoxDecoration(
          color: MalasColors.bgBrand,
          shape: BoxShape.circle,
        ),
      ),
    );
  }
}

const _exampleQuestions = [
  'Untung bulan ini berapa?',
  'Barang paling laku minggu ini?',
  'Siapa yang belum bayar?',
  'Keluar hari ini berapa?',
];

const _tanyaHeaderHeight = 150.0;

/// Below this a phone is on its side.
const _shortScreenHeight = 480.0;
const _emptyOuterCircle = 96.0;
const _emptyInnerCircle = 72.0;
const _emptyChatIconSize = 36.0;
const _exampleCardHeight = 56.0;
const _exampleIconSize = 20.0;
const _inputRadius = 24.0;
const _sendIconSize = 20.0;
const _spinnerSize = 20.0;
const _maxBubbleWidth = 300.0;
const _questionRadius = 18.0;
const _questionTailRadius = 4.0;
const _typingDotSize = 8.0;
