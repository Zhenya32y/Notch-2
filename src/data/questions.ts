import { QuestionItem } from '../types/quiz';
import { QUESTIONS_PART_1 } from './questionsPart1';
import { QUESTIONS_PART_2 } from './questionsPart2';
import { QUESTIONS_PART_3 } from './questionsPart3';
import { SECTIONS } from './sections';

export const ALL_QUESTIONS: QuestionItem[] = [
  ...QUESTIONS_PART_1,
  ...QUESTIONS_PART_2,
  ...QUESTIONS_PART_3,
];

export const QUESTIONS_BY_ID: Record<string, QuestionItem> = Object.fromEntries(
  ALL_QUESTIONS.map((q) => [q.id, q])
);

export interface ExamTicket {
  id: number;
  title: string;
  subtitle: string;
  questionIds: string[];
  sectionsCovered: number[];
}

/**
 * Generates 21 exam tickets of 20 questions each.
 * Every single one of the 417 questions is guaranteed to appear in the ticket bank.
 * Questions are interleaved across sections so each ticket tests diverse topics.
 */
function buildExamTickets(): ExamTicket[] {
  const totalTickets = 21;
  const ticketsPools: QuestionItem[][] = Array.from({ length: totalTickets }, () => []);

  // Distribute questions round-robin across tickets so each ticket gets a balanced mix of sections 1..26
  ALL_QUESTIONS.forEach((q, idx) => {
    const ticketIndex = idx % totalTickets;
    ticketsPools[ticketIndex].push(q);
  });

  // Ensure every ticket has exactly 20 questions (Ticket 1..18 have 20, Tickets 19..21 have 19 -> top up with high-value multi/figure questions)
  const figureOrMultiQuestions = ALL_QUESTIONS.filter(
    (q) => q.figure || q.type === 'multiple' || q.type === 'order' || q.hasWarning
  );

  return ticketsPools.map((pool, i) => {
    const ticketNum = i + 1;
    const currentIds = new Set(pool.map((q) => q.id));
    let fillIdx = ticketNum * 3;
    while (pool.length < 20 && fillIdx < figureOrMultiQuestions.length * 2) {
      const candidate = figureOrMultiQuestions[fillIdx % figureOrMultiQuestions.length];
      if (!currentIds.has(candidate.id)) {
        pool.push(candidate);
        currentIds.add(candidate.id);
      }
      fillIdx++;
    }

    // Sort questions inside the ticket by sectionId so progression feels logical (from Section 1 to Section 26)
    const sortedPool = [...pool].sort((a, b) => {
      if (a.sectionId !== b.sectionId) return a.sectionId - b.sectionId;
      return a.numberInSection - b.numberInSection;
    });

    const sectionsCovered = Array.from(new Set(sortedPool.map((q) => q.sectionId)));

    return {
      id: ticketNum,
      title: `Билет № ${ticketNum}`,
      subtitle: `${sortedPool.length} вопросов · ${sectionsCovered.length} тем курса`,
      questionIds: sortedPool.map((q) => q.id),
      sectionsCovered,
    };
  });
}

export const EXAM_TICKETS: ExamTicket[] = buildExamTickets();

export function getQuestionsBySection(sectionId: number): QuestionItem[] {
  return ALL_QUESTIONS.filter((q) => q.sectionId === sectionId);
}

/**
 * Generates a test consisting of random questions from each of the 26 sections.
 */
export function generateRandomTestAcrossSections(options?: {
  questionsPerSection?: number;
  shuffleOrder?: boolean;
  prioritizeUnlearnedIds?: Set<string>;
}): QuestionItem[] {
  const perSection = options?.questionsPerSection ?? 1;
  const selected: QuestionItem[] = [];

  for (const sec of SECTIONS) {
    const secPool = getQuestionsBySection(sec.id);
    if (secPool.length === 0) continue;

    let candidates = [...secPool];
    if (options?.prioritizeUnlearnedIds && options.prioritizeUnlearnedIds.size > 0) {
      const unlearnedInSec = candidates.filter((q) =>
        options.prioritizeUnlearnedIds!.has(q.id)
      );
      if (unlearnedInSec.length >= perSection) {
        candidates = unlearnedInSec;
      }
    }

    // Shuffle candidates for this section
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

    selected.push(...candidates.slice(0, perSection));
  }

  if (options?.shuffleOrder) {
    for (let i = selected.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = selected[i];
      selected[i] = selected[j];
      selected[j] = tmp;
    }
  }

  return selected;
}

export function getPenaltyQuestions(
  sectionId: number,
  excludeIds: Set<string>,
  count: number = 5
): QuestionItem[] {
  // Prefer questions from the same section first, then adjacent sections in the same thematic block
  const sameSection = ALL_QUESTIONS.filter(
    (q) => q.sectionId === sectionId && !excludeIds.has(q.id)
  );
  if (sameSection.length >= count) {
    return sameSection.slice(0, count);
  }

  const nearbySections = ALL_QUESTIONS.filter(
    (q) =>
      Math.abs(q.sectionId - sectionId) <= 2 &&
      q.sectionId !== sectionId &&
      !excludeIds.has(q.id)
  );
  return [...sameSection, ...nearbySections].slice(0, count);
}

export function checkAnswerCorrectness(
  question: QuestionItem,
  userAnswers: string[]
): boolean {
  if (question.type === 'order') {
    if (userAnswers.length !== question.correctAnswers.length) return false;
    return question.correctAnswers.every((ans, idx) => userAnswers[idx] === ans);
  }

  if (question.type === 'single') {
    return (
      userAnswers.length === 1 &&
      question.correctAnswers.includes(userAnswers[0])
    );
  }

  if (userAnswers.length !== question.correctAnswers.length) return false;
  const correctSet = new Set(question.correctAnswers);
  return userAnswers.every((ans) => correctSet.has(ans));
}

export interface OptionDiagnostic {
  optionId: string;
  optionText: string;
  formula?: boolean;
  kind:
    | 'correct_selected' // User picked it and it's right
    | 'wrong_selected' // User picked it and it's wrong (false positive)
    | 'correct_missed' // User didn't pick it, but it was required (false negative)
    | 'order_match' // Correct position in order question
    | 'order_mismatch'; // Wrong position in order question
  positionIndex?: number;
  expectedOptionId?: string;
  expectedOptionText?: string;
  note: string;
}

export interface MistakeDiagnosticReport {
  isCorrect: boolean;
  headline: string;
  summaryReason: string;
  optionDiagnostics: OptionDiagnostic[];
  memoryRule: string;
  sectionTitle: string;
}

const SECTION_MEMORY_RULES: Record<number, string> = {
  1: 'Запомните иерархию: Энергосистема (тепло + эл. часть) → ЭЭСиС (генераторы + сети + ЭП) → Электрическая сеть (подстанции + ЛЭП, без генераторов и приёмников).',
  2: 'Ряд классов напряжения в РФ: 0,22; 0,38; 0,66; 3; 6; 10; 20; 35; 110; 150; 220; 330; 500; 750; 1150 кВ. Выше 220 кВ и до 750 кВ — сверхвысокое (СВН); 1150 кВ — ультравысокое (УВН). Номинальное напряжение генератора всегда на 5% выше номинального напряжения сети (кроме 15,75; 20; 24 кВ).',
  3: 'Категории надежности (ПУЭ 1.2.18–1.2.21): I категория (и особая группа с 3-м источником) — угроза жизни, безопасности, взрыв/пожар, сложный техпроцесс; II категория — массовый недоотпуск продукции, простой рабочих; III категория — все остальные (перерыв на ремонт до 1 суток).',
  4: 'Мощность ламп накаливания и ЭП зависит от напряжения нелинейно; у асинхронных двигателей вращающий момент пропорционален квадрату напряжения (M ~ U²), поэтому снижение напряжения вызывает рост тока статора и перегрев.',
  5: 'По ГОСТ 32144-2013: отклонение частоты в синхронизированной системе ±0,2 Гц (95% времени) и ±0,4 Гц (100% времени); в изолированной ±1 Гц и ±5 Гц. Медленные изменения напряжения: ±10% от номинального (в ГОСТ 29322 — нормально ±5%, предельно ±10%).',
  6: 'Золотое правило ЭЭСиС: Частота f однозначно связана с балансом АКТИВНОЙ мощности P (регулируется турбинами АРЧВ/АРЧМ), а Напряжение U связано с балансом РЕАКТИВНОЙ мощности Q (регулируется возбуждением генераторов и КУ). Реактивный ток создаёт основную продольную потерю напряжения ΔU = (PR + QX)/U.',
  7: 'Вращающий момент двигателя уравновешивается моментом сопротивления механизма: при m_вр > m_сопр ротор ускоряется (частота вращения растёт), при m_вр < m_сопр — тормозится.',
  8: 'В суточном графике: АЭС и ТЭЦ работают в базисной части (максимум КПД и минимум манёвренности); КЭС — в базовой и полупиковой; ГЭС и ГАЭС — снимают острые пики (а ГАЭС ночью работает в насосном режиме, заполняя провал графика).',
  9: 'Баланс P (Шведов, т. 2, с. 53–58): расходная часть — нагрузка потребителей и потери активной мощности; располагаемая меньше установленной на СН, резервы и неиспользуемую мощность. Оперативный резерв ~10%, ремонтный ~5%. СН (tgφ ≈ 1,0): ГЭС < КЭС (газ) < ТЭЦ (газ) / АЭС < КЭС (уголь) < ТЭЦ (уголь). Генераторы: ГЭС и ТЭЦ cosφ = 0,8–0,85; КЭС и АЭС cosφ = 0,85–0,9. Баланс P выполняется при небалансе ≤ ½ самого крупного агрегата; баланс Q — при Qрасп ≥ Qтреб (локально).',
  10: 'Формула потерь напряжения ΔU = (PR + QX)/U (Шведов, т. 2, гл. 4): потери растут с P, Q, R, X и падают с U (до 20 кВ R > X). Методы: стабилизация (прямая), ступенчатое (1–2 смены), встречное (случайный график). С ростом номера ответвления РПН напряжение НН снижается; в режиме наибольшей нагрузки nжел округляют до ближайшего меньшего целого.',
  11: 'Средства регулирования напряжения (Шведов, т. 2, с. 102–112): генераторы (±5 %) и ПБВ (сезонно, с отключением, < 35 кВ и все повышающие станций); РПН (суточно под нагрузкой, ≥ 35 кВ) и ЛРТ (на стороне НН автотрансформаторов). По ПУЭ п. 1.2.23: ≥ 1,05·Uном в максимум (округление nжел к меньшему целому) и ≤ 1,00·Uном в минимум (округление nжел к большему целому).',
  12: 'Типовые графики (Шведов, т. 2, с. 10–22): суточный (рис. 1.2), недельный (рис. 1.3), годовой (рис. 1.4, зимний максимум и летний провал), годовой по продолжительности (рис. 1.5,б). Жилой дом — вечерний пик; школа — 9–13 ч; 1 смена — днём с провалом на обед; 2 смены — 8–22 ч; 3 смены — ровный круглосуточный.',
  13: 'Коэффициент участия в максимуме (Шведов, т. 2, с. 24, 37, ф-ла 1.9): отношение нагрузки одного потребителя в момент максимума другого к его собственному максимуму. Если максимум одного целиком внутри максимума другого, kу = 1,0.',
  14: 'Показатели графиков (Шведов, т. 2, с. 11–13, 23–25): W = ∫P dt; Pср = (1/T)∫P dt; Pск = √((1/T)∫P² dt); α = Pнм/Pнб ≤ β = kз.г = Pср/Pнб (оба от 0 до 1); kф = Pск/Pср ≥ 1; kу от 0 до 1. Зоны: базовая 0..Pнм, полупиковая Pнм..Pср, пиковая Pср..Pнб.',
  15: 'Факторы графиков (Шведов, т. 2, с. 25–36): ПС 110/10 плотнее и равномернее ТП 10/0,4. Промнагрузка: годовой максимум в декабре, неделя неравномернее, сутки плотнее, год ровнее. Непромышленная: зимой максимум вечером, годовой максимум в январе–феврале, неделя ровнее, сутки менее плотные. Базовые — широта и день недели; случайные — температура, ветер, осадки (ветер, осадки сами по себе и долгота почти не влияют).',
  16: 'Коэффициент мощности cos φ: у ламп накаливания и печей сопротивления cos φ ≈ 1,0; у промышленных предприятий с АД без компенсации cos φ ≈ 0,7–0,8; у сварочных трансформаторов и дуговых печей — низкий (0,4–0,6).',
  17: 'На P-Q-диаграмме турбогенератора: дуга AB — ограничение по току ротора (перегрев обмотки возбуждения в режиме выдачи Q); дуга BC — ограничение по току статора; дуга CD — ограничение по нагреву торцевых зон статора в режиме недовозбуждения (потребления Q); вертикаль — предел мощности турбины.',
  18: 'Установка КУ (генерация Q_КУ в узле нагрузки) разгружает сеть от реактивного тока: полная мощность S и ток I в линии уменьшаются → активные потери ΔP, реактивные потери ΔQ и потеря напряжения ΔU в линии СНИЖАЮТСЯ, а напряжение у потребителя U₂ ПОВЫШАЕТСЯ.',
  19: 'Компенсирующие устройства: БСК (конденсаторы) — только выдают Q, но имеют отрицательный регулирующий эффект (Q_БСК ~ U²); СК (синхронные компенсаторы) и СТК/СТАТКОМ — плавно и быстро выдают и потребляют Q; ШР (шунтирующие реакторы) — потребляют избыточную зарядную мощность линий СВН.',
  20: 'Условие баланса с КУ: Q_с + Q_КУ = Q_н + ΔQ. Установка КУ непосредственно в узлах нагрузки (в распределительных сетях) даёт максимальный эффект снижения потерь ΔP на всех ступенях трансформации выше.',
  21: 'В электрических сетях России относительные потери электроэнергии составляют порядка 9–11% от отпуска в сеть, что выше уровня ряда промышленно развитых стран (4–7%) из-за протяжённости сетей и структуры классов напряжения.',
  22: 'Структура потерь: наибольшая доля нагрузочных потерь приходится на распределительные сети 0,4–10 кВ и 35–110 кВ; потери холостого хода (условно-постоянные) преобладают в трансформаторах, а потери на корону — в воздушных линиях СВН (330–750 кВ) при плохой погоде.',
  23: 'Классификация потерь: Отчётные (фактические) = Технические (нагрузочные ΔW_н + условно-постоянные ΔW_уп) + Коммерческие (погрешности учёта, хищения, неплатежи) + Расход на собственные нужды подстанций.',
  24: 'Нагрузочные потери квадратично зависят от тока (ΔP ~ I² ~ (P² + Q²)/U²): повышение напряжения U, повышение cos φ и выравнивание графика нагрузки (снижение k_ф) радикально снижают нагрузочные потери.',
  25: 'Время наибольших потерь τ всегда меньше числа часов использования максимальной нагрузки T_нб (при неравномерном графике τ < T_нб ≤ 8760 ч). Только при идеально плоском графике (P = const весь год) τ = T_нб = 8760 ч. Потери за год: ΔW = ΔP_макс · τ.',
  26: 'Мероприятия по снижению потерь делятся на: организационные (беззатратные — оптимизация мест размыкания контуров, отключение трансформаторов в малые нагрузки, фазировка) и технические (с капиталовложениями — установка КУ, замена проводов и трансформаторов).',
};

export function analyzeMistake(
  question: QuestionItem,
  userAnswers: string[]
): MistakeDiagnosticReport {
  const isCorrect = checkAnswerCorrectness(question, userAnswers);
  const sectionObj = SECTIONS.find((s) => s.id === question.sectionId);
  const sectionTitle = sectionObj
    ? `Раздел ${sectionObj.id}. ${sectionObj.title}`
    : `Раздел ${question.sectionId}`;
  const memoryRule =
    SECTION_MEMORY_RULES[question.sectionId] ||
    'Внимательно сверяйте формулировку вопроса с определениями конспекта лекций и нормами ПУЭ/ГОСТ.';

  const optionDiagnostics: OptionDiagnostic[] = [];

  if (question.type === 'order') {
    question.correctAnswers.forEach((expectedId, index) => {
      const userId = userAnswers[index];
      const userOpt = question.options.find((o) => o.id === userId);
      const expectedOpt = question.options.find((o) => o.id === expectedId);
      const match = userId === expectedId;

      optionDiagnostics.push({
        optionId: userId || '—',
        optionText: userOpt ? `${userOpt.id}) ${userOpt.text}` : 'Не выбрано',
        formula: userOpt?.formula,
        kind: match ? 'order_match' : 'order_mismatch',
        positionIndex: index + 1,
        expectedOptionId: expectedId,
        expectedOptionText: expectedOpt
          ? `${expectedOpt.id}) ${expectedOpt.text}`
          : expectedId,
        note: match
          ? `Позиция ${index + 1} указана верно.`
          : `Ошибка на позиции ${index + 1}: вы поставили «${userOpt ? userOpt.id + ') ' + userOpt.text : '—'}», а должно быть «${expectedOpt ? expectedOpt.id + ') ' + expectedOpt.text : expectedId}».`,
      });
    });

    const wrongPositions = optionDiagnostics.filter(
      (d) => d.kind === 'order_mismatch'
    ).length;

    return {
      isCorrect,
      headline: isCorrect
        ? 'Последовательность составлена абсолютно верно!'
        : `Нарушен порядок следования элементов (ошибок по позициям: ${wrongPositions} из ${question.correctAnswers.length})`,
      summaryReason: isCorrect
        ? 'Все 4 элемента ранжированы в точном соответствии с балансом мощностей энергосистемы.'
        : `Правильная последовательность: ${question.correctAnswers.join(' → ')}. Ваш ответ: ${userAnswers.length ? userAnswers.join(' → ') : 'не заполнено'}.`,
      optionDiagnostics,
      memoryRule,
      sectionTitle,
    };
  }

  if (question.type === 'matching') {
    question.options.forEach((opt) => {
      const expectedPair = question.correctAnswers.find((ans) =>
        ans.startsWith(`${opt.id}:`)
      );
      const expectedVal = expectedPair
        ? expectedPair.slice(opt.id.length + 1)
        : '';
      const userPair = userAnswers.find((ans) => ans.startsWith(`${opt.id}:`));
      const userVal = userPair ? userPair.slice(opt.id.length + 1) : '';
      const isMatch = userVal === expectedVal && Boolean(userVal);

      optionDiagnostics.push({
        optionId: opt.id,
        optionText: `${opt.text}: ${userVal || 'не выбрано'}`,
        kind: isMatch ? 'correct_selected' : 'wrong_selected',
        note: isMatch
          ? `Верно: для «${opt.text}» соответствует ${expectedVal}.`
          : `Ошибка: выбрано «${userVal || 'не выбрано'}», правильный интервал: ${expectedVal}.`,
      });
    });

    const wrongCount = optionDiagnostics.filter(
      (d) => d.kind === 'wrong_selected'
    ).length;

    return {
      isCorrect,
      headline: isCorrect
        ? 'Все соответствия интервалов указаны абсолютно верно!'
        : `Допущены неточности в сопоставлении интервалов (ошибок: ${wrongCount} из ${question.options.length})`,
      summaryReason: isCorrect
        ? 'Все показатели сопоставлены с их нормативными интервалами коэффициентов мощности.'
        : `Правильное сопоставление: ${question.options
            .map((o) => {
              const exp = question.correctAnswers
                .find((a) => a.startsWith(`${o.id}:`))
                ?.slice(o.id.length + 1);
              return `${o.text} → ${exp}`;
            })
            .join('; ')}.`,
      optionDiagnostics,
      memoryRule,
      sectionTitle,
    };
  }

  // Single or Multiple choice
  const userSet = new Set(userAnswers);
  const correctSet = new Set(question.correctAnswers);

  question.options.forEach((opt) => {
    const isSelected = userSet.has(opt.id);
    const isRight = correctSet.has(opt.id);

    if (isSelected && isRight) {
      optionDiagnostics.push({
        optionId: opt.id,
        optionText: opt.text,
        formula: opt.formula,
        kind: 'correct_selected',
        note:
          question.type === 'multiple'
            ? 'Верно отмеченный вариант (входит в правильный набор).'
            : question.correctAnswers.length > 1
              ? 'Верный ответ выбран правильно (засчитывается любой из допустимых вариантов).'
              : 'Единственно верный ответ выбран правильно.',
      });
    } else if (isSelected && !isRight) {
      optionDiagnostics.push({
        optionId: opt.id,
        optionText: opt.text,
        formula: opt.formula,
        kind: 'wrong_selected',
        note:
          question.type === 'multiple'
            ? 'Ошибочно выбранный вариант — это утверждение/значение не подходит под условие вопроса.'
            : 'Вы выбрали этот вариант, но он неверный — см. пояснение по конспекту ниже.',
      });
    } else if (!isSelected && isRight && !(question.type === 'single' && isCorrect)) {
      optionDiagnostics.push({
        optionId: opt.id,
        optionText: opt.text,
        formula: opt.formula,
        kind: 'correct_missed',
        note:
          question.type === 'multiple'
            ? 'Упущен верный вариант! В вопросах с множественным выбором необходимо отметить все правильные пункты без исключения.'
            : question.correctAnswers.length > 1
              ? 'Этот вариант также является допустимым верным ответом на вопрос.'
              : 'Именно этот вариант является правильным ответом на вопрос.',
      });
    }
  });

  const wrongSelectedCount = optionDiagnostics.filter(
    (d) => d.kind === 'wrong_selected'
  ).length;
  const missedCorrectCount = optionDiagnostics.filter(
    (d) => d.kind === 'correct_missed'
  ).length;

  let headline = 'Ответ верный!';
  let summaryReason = 'Вы правильно определили все верные варианты ответа.';

  if (!isCorrect) {
    if (question.type === 'single') {
      const chosenOpt = question.options.find((o) => o.id === userAnswers[0]);
      if (question.correctAnswers.length > 1) {
        const rightOptsText = question.correctAnswers
          .map((id) => {
            const opt = question.options.find((o) => o.id === id);
            return opt ? `«${opt.id}) ${opt.text}»` : `«${id}»`;
          })
          .join(' или ');
        headline = `Ошибка: выбран вариант «${userAnswers[0] || '—'}» вместо «${question.correctAnswers.join('» или «')}»`;
        summaryReason = `Вы ответили «${chosenOpt ? chosenOpt.id + ') ' + chosenOpt.text : '—'}», однако правильным является ${rightOptsText}.`;
      } else {
        const rightOpt = question.options.find(
          (o) => o.id === question.correctAnswers[0]
        );
        headline = `Ошибка: выбран вариант «${userAnswers[0] || '—'}» вместо «${question.correctAnswers[0]}»`;
        summaryReason = `Вы ответили «${chosenOpt ? chosenOpt.id + ') ' + chosenOpt.text : '—'}», однако правильным является вариант «${rightOpt ? rightOpt.id + ') ' + rightOpt.text : question.correctAnswers[0]}».`;
      }
    } else {
      const parts: string[] = [];
      if (wrongSelectedCount > 0) {
        parts.push(`выбрано лишних неверных вариантов: ${wrongSelectedCount}`);
      }
      if (missedCorrectCount > 0) {
        parts.push(`не отмечено верных вариантов: ${missedCorrectCount}`);
      }
      headline = `Неполный или ошибочный набор ответов (${parts.join(', ')})`;
      summaryReason = `Для зачёта вопроса № ${question.id} требовалось выбрать комбинацию [${question.correctAnswers.join(', ')}] (всего ${question.correctAnswers.length} вар.), а вы указали [${userAnswers.join(', ') || 'ничего'}].`;
    }
  }

  return {
    isCorrect,
    headline,
    summaryReason,
    optionDiagnostics,
    memoryRule,
    sectionTitle,
  };
}

export function isQuestionNotInLecture(question: QuestionItem): boolean {
  return (
    question.sourceType === 'external' ||
    question.sourceType === 'ambiguous' ||
    Boolean(question.hasWarning)
  );
}
