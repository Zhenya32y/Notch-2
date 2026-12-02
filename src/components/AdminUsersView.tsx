import React, { useEffect, useState, useMemo } from 'react';
import {
  Users,
  Download,
  FileSpreadsheet,
  FileJson,
  Search,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Bookmark,
  Clock,
} from 'lucide-react';
import {
  UserAccountRecord,
  subscribeToAllUserAccountsForAdmin,
  FIREBASE_PROJECT_ID,
  ADMIN_EMAIL,
} from '../lib/firebase';

interface AdminUsersViewProps {
  totalQuestionsCount: number;
  test2TotalCount?: number;
  test3TotalCount?: number;
  onEnsureSync?: () => Promise<void>;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({
  totalQuestionsCount,
  test2TotalCount = 417,
  test3TotalCount = 234,
  onEnsureSync,
}) => {
  const [accounts, setAccounts] = useState<UserAccountRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorText(null);
    if (onEnsureSync) {
      onEnsureSync().catch(() => {});
    }
    const unsub = subscribeToAllUserAccountsForAdmin(
      (data) => {
        setAccounts(data);
        setLoading(false);
        setErrorText(null);
      },
      () => {
        setErrorText(
          'Не удалось загрузить базу пользователей. Проверьте, что вы вошли под администраторской почтой ' +
            ADMIN_EMAIL
        );
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (acc) =>
        acc.email.toLowerCase().includes(q) ||
        acc.displayName.toLowerCase().includes(q) ||
        acc.userId.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const formatDate = (ms: number | null) => {
    if (!ms) return '—';
    return new Date(ms).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Export as CSV compatible with Microsoft Excel / Google Sheets (UTF-8 BOM + semicolon separator for RU Excel)
  const handleDownloadCsv = () => {
    const headers = [
      'Имя / Никнейм',
      'Email',
      'Способ входа',
      `Тест 2: изучено (из ${test2TotalCount})`,
      'Тест 2 (%)',
      'Тест 2: ошибок',
      'Тест 2: избранное',
      `Тест 3: изучено (из ${test3TotalCount})`,
      'Тест 3 (%)',
      'Тест 3: ошибок',
      'Тест 3: избранное',
      `Всего изучено (из ${totalQuestionsCount})`,
      'Общий процент (%)',
      'Всего ошибок',
      'Всего в избранном',
      'Дата регистрации',
      'Последняя активность',
      'UID пользователя',
    ];

    const escapeCsvCell = (val: string | number) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = filteredAccounts.map((acc) => {
      const t2Solved = acc.test2SolvedCount ?? 0;
      const t2Mistakes = acc.test2MistakesCount ?? 0;
      const t2Bookmarked = acc.test2BookmarkedCount ?? 0;
      const t2Percent = Math.round((t2Solved / Math.max(1, test2TotalCount)) * 100);

      const t3Solved = acc.test3SolvedCount ?? 0;
      const t3Mistakes = acc.test3MistakesCount ?? 0;
      const t3Bookmarked = acc.test3BookmarkedCount ?? 0;
      const t3Percent = Math.round((t3Solved / Math.max(1, test3TotalCount)) * 100);

      const percent = Math.round(
        (acc.solvedCount / Math.max(1, totalQuestionsCount)) * 100
      );
      return [
        escapeCsvCell(acc.displayName),
        escapeCsvCell(acc.email),
        escapeCsvCell(
          acc.authProvider.includes('google') ? 'Google' : 'Email / Пароль'
        ),
        escapeCsvCell(t2Solved),
        escapeCsvCell(`${t2Percent}%`),
        escapeCsvCell(t2Mistakes),
        escapeCsvCell(t2Bookmarked),
        escapeCsvCell(t3Solved),
        escapeCsvCell(`${t3Percent}%`),
        escapeCsvCell(t3Mistakes),
        escapeCsvCell(t3Bookmarked),
        escapeCsvCell(acc.solvedCount),
        escapeCsvCell(`${percent}%`),
        escapeCsvCell(acc.mistakesCount),
        escapeCsvCell(acc.bookmarkedCount),
        escapeCsvCell(formatDate(acc.createdAtMs)),
        escapeCsvCell(formatDate(acc.updatedAtMs)),
        escapeCsvCell(acc.userId),
      ].join(';');
    });

    // \uFEFF BOM ensures Russian Cyrillic opens properly in Microsoft Excel on Windows/macOS
    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `users_accounts_${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Export full structured JSON
  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      totalAccounts: filteredAccounts.length,
      accounts: filteredAccounts.map((acc) => {
        const t2Solved = acc.test2SolvedCount ?? 0;
        const t3Solved = acc.test3SolvedCount ?? 0;
        return {
          userId: acc.userId,
          displayName: acc.displayName,
          email: acc.email,
          authProvider: acc.authProvider,
          test2: {
            solvedCount: t2Solved,
            totalQuestions: test2TotalCount,
            progressPercent: Math.round(
              (t2Solved / Math.max(1, test2TotalCount)) * 100
            ),
            mistakesCount: acc.test2MistakesCount ?? 0,
            bookmarkedCount: acc.test2BookmarkedCount ?? 0,
          },
          test3: {
            solvedCount: t3Solved,
            totalQuestions: test3TotalCount,
            progressPercent: Math.round(
              (t3Solved / Math.max(1, test3TotalCount)) * 100
            ),
            mistakesCount: acc.test3MistakesCount ?? 0,
            bookmarkedCount: acc.test3BookmarkedCount ?? 0,
          },
          solvedCount: acc.solvedCount,
          totalQuestions: totalQuestionsCount,
          progressPercent: Math.round(
            (acc.solvedCount / Math.max(1, totalQuestionsCount)) * 100
          ),
          mistakesCount: acc.mistakesCount,
          bookmarkedCount: acc.bookmarkedCount,
          registeredAt: acc.createdAtMs
            ? new Date(acc.createdAtMs).toISOString()
            : null,
          lastActiveAt: acc.updatedAtMs
            ? new Date(acc.updatedAtMs).toISOString()
            : null,
        };
      }),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `users_accounts_${dateStamp}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const firebaseConsoleUsersUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/users`;

  return (
    <div className="space-y-5">
      {/* Header & Export Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              <Users className="w-4 h-4" />
              <span>Панель администратора · {ADMIN_EMAIL}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
              База зарегистрированных аккаунтов ({accounts.length})
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              Здесь в реальном времени отображаются все пользователи, вошедшие в
              тренажёр, их электронная почта и статистика прохождения вопросов.
              Вы можете в один клик выгрузить таблицу себе на компьютер.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={filteredAccounts.length === 0}
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Скачать таблицу CSV (для Excel)</span>
            </button>

            <button
              type="button"
              disabled={filteredAccounts.length === 0}
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <FileJson className="w-4 h-4" />
              <span>Скачать JSON</span>
            </button>

            <a
              href={firebaseConsoleUsersUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              title="Открыть полный список Authentication в консоли Firebase"
            >
              <span>Firebase Console</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Search Filter Bar */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск по имени, почте (email) или ID..."
              className="w-full pl-9 pr-3.5 py-2 rounded-xl text-xs sm:text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            Показано аккаунтов: <strong>{filteredAccounts.length}</strong> из{' '}
            {accounts.length}
          </div>
        </div>
      </div>

      {errorText && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-800 dark:text-rose-200">
          {errorText}
        </div>
      )}

      {/* Accounts Table */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
          Загрузка списка зарегистрированных пользователей...
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <Download className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-base font-bold text-slate-900 dark:text-slate-100">
            Список аккаунтов пока пуст
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Как только пользователи войдут в аккаунт и подтвердят свою почту, их
            данные и прогресс автоматически появятся в этой таблице.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3.5 px-4">Пользователь</th>
                  <th className="py-3.5 px-4">E-mail / Вход</th>
                  <th className="py-3.5 px-4">Тест 2 (из {test2TotalCount})</th>
                  <th className="py-3.5 px-4">Тест 3 (из {test3TotalCount})</th>
                  <th className="py-3.5 px-4">Всего (из {totalQuestionsCount})</th>
                  <th className="py-3.5 px-4">Активность</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
                {filteredAccounts.map((acc) => {
                  const pct = Math.round(
                    (acc.solvedCount / Math.max(1, totalQuestionsCount)) * 100
                  );
                  const t2Solved = acc.test2SolvedCount ?? 0;
                  const t2Mistakes = acc.test2MistakesCount ?? 0;
                  const t2Bookmarked = acc.test2BookmarkedCount ?? 0;
                  const pct2 = Math.round(
                    (t2Solved / Math.max(1, test2TotalCount)) * 100
                  );

                  const t3Solved = acc.test3SolvedCount ?? 0;
                  const t3Mistakes = acc.test3MistakesCount ?? 0;
                  const t3Bookmarked = acc.test3BookmarkedCount ?? 0;
                  const pct3 = Math.round(
                    (t3Solved / Math.max(1, test3TotalCount)) * 100
                  );

                  return (
                    <tr
                      key={acc.userId}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {acc.displayName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate max-w-[160px]">
                          ID: {acc.userId}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-mono text-xs sm:text-sm text-blue-600 dark:text-blue-400 font-medium">
                          {acc.email}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {acc.authProvider.includes('google')
                            ? 'Google'
                            : 'Email / Пароль'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {t2Solved}
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            ({pct2}%)
                          </span>
                        </div>
                        <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${Math.min(100, pct2)}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-2.5 mt-1.5 font-mono text-[11px]">
                          <span
                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400"
                            title="Ошибок в Тесте 2"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {t2Mistakes}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"
                            title="В избранном в Тесте 2"
                          >
                            <Bookmark className="w-3 h-3" />
                            {t2Bookmarked}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {t3Solved}
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            ({pct3}%)
                          </span>
                        </div>
                        <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
                          <div
                            className="bg-blue-500 h-full"
                            style={{ width: `${Math.min(100, pct3)}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-2.5 mt-1.5 font-mono text-[11px]">
                          <span
                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400"
                            title="Ошибок в Тесте 3"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {t3Mistakes}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"
                            title="В избранном в Тесте 3"
                          >
                            <Bookmark className="w-3 h-3" />
                            {t3Bookmarked}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {acc.solvedCount}
                          </span>
                          <span className="text-xs text-slate-400 font-mono">
                            ({pct}%)
                          </span>
                        </div>
                        <div className="w-24 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
                          <div
                            className="bg-slate-600 dark:bg-slate-300 h-full"
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                        <div className="flex items-center gap-2.5 mt-1.5 font-mono text-[11px]">
                          <span
                            className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400"
                            title="Всего ошибок"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            {acc.mistakesCount}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"
                            title="Всего в избранном"
                          >
                            <Bookmark className="w-3 h-3" />
                            {acc.bookmarkedCount}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 font-mono">
                        <div className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{formatDate(acc.updatedAtMs)}</span>
                        </div>
                        {acc.createdAtMs && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Рег.: {formatDate(acc.createdAtMs)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
