import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearServiceAccessToken,
  GOOGLE_SERVICE_LABELS,
  signInToGoogleService,
  type GoogleServiceId,
} from '../firebase';
import { sanitizeExternalUrl } from '../utils/safeUrl';
import {
  buildMinecraftChronicleText,
  CHAT_CONSOLE_CONFIG_URL,
  ChatAppNotConfiguredError,
  createCalendarEvent,
  createClassroomCourse,
  createCourseAnnouncement,
  createCourseWork,
  createCourseWorkMaterial,
  createGoogleContact,
  createGoogleTask,
  createMeetSpace,
  createMinecraftDoc,
  createMinecraftNote,
  createMinecraftPollForm,
  createMinecraftPresentation,
  deleteCalendarEvent,
  deleteCourseAnnouncement,
  deleteCourseWork,
  deleteGoogleTask,
  getGoogleDocContent,
  getGoogleForm,
  getPresentationOverview,
  listCalendarEvents,
  listChatMessages,
  listChatSpaces,
  listClassroomCourses,
  listCourseAnnouncements,
  listCourseStudents,
  listCourseWork,
  listCourseWorkMaterials,
  listFormResponses,
  listGoogleContacts,
  listGoogleDocs,
  listGoogleForms,
  listGoogleSlides,
  listMeetConferenceRecords,
  listMinecraftNotes,
  listTaskLists,
  listTasksInList,
  sendChatMessage,
  toggleGoogleTaskStatus,
  WorkspaceAuthError,
  type CalendarEventItem,
  type ChatMessageItem,
  type ChatSpaceItem,
  type ClassroomAnnouncement,
  type ClassroomCourse,
  type ClassroomCourseWork,
  type ClassroomCourseWorkMaterial,
  type ClassroomStudent,
  type ContactSummary,
  type DriveDocSummary,
  type FormDetail,
  type FormResponseSummary,
  type GoogleTaskItem,
  type KeepOrDriveNote,
  type MeetConferenceRecord,
  type MeetSpaceInfo,
  type TaskListItem,
  type WorkspaceWorldContext,
} from '../services/googleWorkspace';
import { GoogleSignInButton } from './GoogleSignInButton';

export type WorkspaceServiceTab =
  | 'calendar'
  | 'docs'
  | 'slides'
  | 'tasks'
  | 'chat'
  | 'forms'
  | 'keep'
  | 'meet'
  | 'contacts'
  | 'classroom';

interface GoogleWorkspaceModalProps {
  authUser: User | null;
  serviceTokens: Partial<Record<GoogleServiceId, string>>;
  worldContext: WorkspaceWorldContext;
  onOpenSheets: () => void;
  onOpenGmail: () => void;
  onOpenMaps: () => void;
  onOpenGmailWithRecipient?: (email: string) => void;
  onClose: () => void;
}

const SERVICE_TABS: ReadonlyArray<{ id: WorkspaceServiceTab; label: string; subtitle: string }> = [
  { id: 'calendar', label: 'Календарь', subtitle: 'Планируйте кооп-сессии и рейды в Google Календаре' },
  { id: 'docs', label: 'Документы', subtitle: 'Создавайте хроники мира и читайте Google Документы' },
  { id: 'slides', label: 'Презентации', subtitle: 'Собирайте презентации построек в Google Презентациях' },
  { id: 'tasks', label: 'Задачи', subtitle: 'Ведите список игровых целей и строек в Google Задачах' },
  { id: 'chat', label: 'Чат', subtitle: 'Общайтесь в пространствах Google Chat и делитесь комнатой' },
  { id: 'forms', label: 'Формы', subtitle: 'Создавайте опросы для игроков и смотрите ответы Google Форм' },
  { id: 'keep', label: 'Keep', subtitle: 'Храните заметки о координатах и рецептах (Keep / Google Диск)' },
  { id: 'meet', label: 'Meet', subtitle: 'Создавайте голосовые и видеозвонки Google Meet для кооператива' },
  { id: 'contacts', label: 'Контакты', subtitle: 'Находите друзей в Google Контактах и добавляйте союзников' },
  { id: 'classroom', label: 'Класс', subtitle: 'Управляйте курсами, объявлениями, заданиями и материалами Google Класса' },
];

type PendingWorkspaceAction =
  | { kind: 'create_event'; summary: string; description: string; startIso: string; durationMinutes: number }
  | { kind: 'delete_event'; event: CalendarEventItem }
  | { kind: 'create_doc'; title: string; body: string }
  | { kind: 'create_slide'; title: string; body: string }
  | { kind: 'create_task'; taskListId: string; title: string; notes: string }
  | { kind: 'toggle_task'; taskListId: string; task: GoogleTaskItem; nextCompleted: boolean }
  | { kind: 'delete_task'; taskListId: string; task: GoogleTaskItem }
  | { kind: 'send_chat'; space: ChatSpaceItem; text: string }
  | { kind: 'create_form'; title: string; question: string; options: string[] }
  | { kind: 'create_note'; title: string; body: string }
  | { kind: 'create_meet' }
  | { kind: 'create_contact'; givenName: string; email: string; phone: string }
  | { kind: 'create_course'; name: string; section: string; room: string }
  | { kind: 'create_announcement'; course: ClassroomCourse; text: string; attachLink: boolean }
  | { kind: 'delete_announcement'; course: ClassroomCourse; announcement: ClassroomAnnouncement }
  | {
      kind: 'create_coursework';
      course: ClassroomCourse;
      title: string;
      description: string;
      maxPoints: number;
      attachLink: boolean;
    }
  | { kind: 'delete_coursework'; course: ClassroomCourse; work: ClassroomCourseWork }
  | { kind: 'create_material'; course: ClassroomCourse; title: string; description: string; attachLink: boolean };

function formatDateTimeRu(iso?: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getDefaultLocalDateTime(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GoogleWorkspaceModal({
  authUser,
  serviceTokens,
  worldContext,
  onOpenSheets,
  onOpenGmail,
  onOpenMaps,
  onOpenGmailWithRecipient,
  onClose,
}: GoogleWorkspaceModalProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceServiceTab>('calendar');
  const accessToken = serviceTokens[activeTab] ?? null;
  const activeServiceLabel = GOOGLE_SERVICE_LABELS[activeTab];
  const [signingIn, setSigningIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [chatSetupRequired, setChatSetupRequired] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingWorkspaceAction | null>(null);

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [eventTitle, setEventTitle] = useState(`Кооп Minecraft · ${worldContext.roomId}`);
  const [eventStartLocal, setEventStartLocal] = useState(getDefaultLocalDateTime);
  const [eventDuration, setEventDuration] = useState(60);

  // Docs state
  const [docsList, setDocsList] = useState<DriveDocSummary[]>([]);
  const [docTitleInput, setDocTitleInput] = useState(`Хроника мира ${worldContext.seed}`);
  const [openedDoc, setOpenedDoc] = useState<{ title: string; text: string } | null>(null);

  // Slides state
  const [slidesList, setSlidesList] = useState<DriveDocSummary[]>([]);
  const [slideTitleInput, setSlideTitleInput] = useState(`Презентация мира ${worldContext.seed}`);
  const [openedPres, setOpenedPres] = useState<{
    title: string;
    slides: Array<{ index: number; objectId: string; previewText: string }>;
  } | null>(null);

  // Tasks state
  const [taskLists, setTaskLists] = useState<TaskListItem[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  // Chat state
  const [chatSpaces, setChatSpaces] = useState<ChatSpaceItem[]>([]);
  const [selectedSpace, setSelectedSpace] = useState<ChatSpaceItem | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatText, setChatText] = useState(
    `Заходите в Minecraft! Комната: ${worldContext.roomId} · ${worldContext.inviteUrl}`,
  );

  // Forms state
  const [formsList, setFormsList] = useState<DriveDocSummary[]>([]);
  const [formTitleInput, setFormTitleInput] = useState(`Опрос Minecraft (${worldContext.seed})`);
  const [formQuestionInput, setFormQuestionInput] = useState('Какая цель на следующую сессию?');
  const [formOptionsInput, setFormOptionsInput] = useState('Поход в Незер, Стройка базы, Дракон Энда');
  const [openedForm, setOpenedForm] = useState<FormDetail | null>(null);
  const [formResponses, setFormResponses] = useState<FormResponseSummary[]>([]);

  // Keep / Notes state
  const [notes, setNotes] = useState<KeepOrDriveNote[]>([]);
  const [keepApiAvailable, setKeepApiAvailable] = useState(false);
  const [noteTitleInput, setNoteTitleInput] = useState(`Заметка · День ${worldContext.dayCount}`);
  const [noteBodyInput, setNoteBodyInput] = useState(
    `Координаты: X ${Math.round(worldContext.x)}, Y ${Math.round(worldContext.y)}, Z ${Math.round(worldContext.z)} (${worldContext.seed})`,
  );

  // Meet state
  const [createdMeet, setCreatedMeet] = useState<MeetSpaceInfo | null>(null);
  const [meetRecords, setMeetRecords] = useState<MeetConferenceRecord[]>([]);
  const [copiedMeetUrl, setCopiedMeetUrl] = useState(false);

  // Contacts state
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');

  // Classroom state
  const [courses, setCourses] = useState<ClassroomCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [classroomSubTab, setClassroomSubTab] = useState<'announcements' | 'coursework' | 'materials' | 'students'>('announcements');
  const [announcements, setAnnouncements] = useState<ClassroomAnnouncement[]>([]);
  const [courseWorkList, setCourseWorkList] = useState<ClassroomCourseWork[]>([]);
  const [materialsList, setMaterialsList] = useState<ClassroomCourseWorkMaterial[]>([]);
  const [studentsList, setStudentsList] = useState<ClassroomStudent[]>([]);
  const [newCourseName, setNewCourseName] = useState(`Minecraft Класс · ${worldContext.seed}`);
  const [newCourseSection, setNewCourseSection] = useState('Кооперативное выживание');
  const [announcementText, setAnnouncementText] = useState(
    `Подключайтесь к нашему уроку в Minecraft! Сид: ${worldContext.seed}, комната: ${worldContext.roomId}`,
  );
  const [assignmentTitle, setAssignmentTitle] = useState(`Постройка базы · День ${worldContext.dayCount}`);
  const [assignmentDesc, setAssignmentDesc] = useState(
    `Исследуйте мир (${worldContext.seed}), найдите ресурсы и постройте убежище возле координат X ${Math.round(worldContext.x)}, Z ${Math.round(worldContext.z)}.`,
  );
  const [assignmentPoints, setAssignmentPoints] = useState(100);
  const [materialTitle, setMaterialTitle] = useState(`Хроника и гайд мира ${worldContext.seed}`);
  const [showNewCourseForm, setShowNewCourseForm] = useState(false);

  const handleApiError = useCallback(
    (err: unknown) => {
      if (err instanceof WorkspaceAuthError) {
        clearServiceAccessToken(activeTab);
        setErrorMessage(err.message);
        return;
      }
      if (err instanceof ChatAppNotConfiguredError) {
        setChatSetupRequired(true);
        setErrorMessage(err.message);
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg || `Ошибка обращения к сервису ${GOOGLE_SERVICE_LABELS[activeTab]}.`);
    },
    [activeTab],
  );

  const loadActiveTabData = useCallback(
    async (token: string, tab: WorkspaceServiceTab) => {
      setLoading(true);
      setErrorMessage(null);
      setChatSetupRequired(false);
      try {
        if (tab === 'calendar') {
          setEvents(await listCalendarEvents(token));
        } else if (tab === 'docs') {
          setDocsList(await listGoogleDocs(token));
        } else if (tab === 'slides') {
          setSlidesList(await listGoogleSlides(token));
        } else if (tab === 'tasks') {
          const lists = await listTaskLists(token);
          setTaskLists(lists);
          const listId = selectedTaskListId && lists.some((l) => l.id === selectedTaskListId)
            ? selectedTaskListId
            : lists[0]?.id || '';
          setSelectedTaskListId(listId);
          if (listId) {
            setTasks(await listTasksInList(token, listId));
          } else {
            setTasks([]);
          }
        } else if (tab === 'chat') {
          const spaces = await listChatSpaces(token);
          setChatSpaces(spaces);
          if (spaces.length > 0) {
            const target = selectedSpace && spaces.some((s) => s.name === selectedSpace.name)
              ? selectedSpace
              : spaces[0];
            setSelectedSpace(target);
            setChatMessages(await listChatMessages(token, target.name));
          } else {
            setSelectedSpace(null);
            setChatMessages([]);
          }
        } else if (tab === 'forms') {
          setFormsList(await listGoogleForms(token));
        } else if (tab === 'keep') {
          const res = await listMinecraftNotes(token);
          setNotes(res.notes);
          setKeepApiAvailable(res.keepApiAvailable);
        } else if (tab === 'meet') {
          setMeetRecords(await listMeetConferenceRecords(token));
        } else if (tab === 'contacts') {
          setContacts(await listGoogleContacts(token, contactSearch));
        } else if (tab === 'classroom') {
          const list = await listClassroomCourses(token);
          setCourses(list);
          const targetId =
            selectedCourseId && list.some((c) => c.id === selectedCourseId)
              ? selectedCourseId
              : list[0]?.id || '';
          setSelectedCourseId(targetId);
          if (targetId) {
            const [anns, works, mats, studs] = await Promise.all([
              listCourseAnnouncements(token, targetId).catch(() => []),
              listCourseWork(token, targetId).catch(() => []),
              listCourseWorkMaterials(token, targetId).catch(() => []),
              listCourseStudents(token, targetId).catch(() => []),
            ]);
            setAnnouncements(anns);
            setCourseWorkList(works);
            setMaterialsList(mats);
            setStudentsList(studs);
          } else {
            setAnnouncements([]);
            setCourseWorkList([]);
            setMaterialsList([]);
            setStudentsList([]);
          }
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
      }
    },
    [contactSearch, handleApiError, selectedCourseId, selectedSpace, selectedTaskListId],
  );

  useEffect(() => {
    if (accessToken) {
      void loadActiveTabData(accessToken, activeTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, activeTab]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInToGoogleService(activeTab);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage(
          `Не удалось войти в ${GOOGLE_SERVICE_LABELS[activeTab]}. Разрешите всплывающие окна и попробуйте снова.`,
        );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleDisconnectService = () => {
    clearServiceAccessToken(activeTab);
    setStatusMessage(null);
    setErrorMessage(null);
  };

  const copyTextSafe = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('input');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedMeetUrl(true);
    window.setTimeout(() => setCopiedMeetUrl(false), 2200);
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm || !accessToken) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusyAction(action.kind);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (action.kind === 'create_event') {
        const created = await createCalendarEvent(accessToken, action);
        setStatusMessage(`Событие «${created.summary}» добавлено в Google Календарь!`);
        await loadActiveTabData(accessToken, 'calendar');
      } else if (action.kind === 'delete_event') {
        await deleteCalendarEvent(accessToken, action.event.id);
        setStatusMessage(`Событие «${action.event.summary}» удалено из Google Календаря.`);
        await loadActiveTabData(accessToken, 'calendar');
      } else if (action.kind === 'create_doc') {
        const created = await createMinecraftDoc(accessToken, action.title, action.body);
        setStatusMessage(`Google Документ «${created.title}» создан!`);
        await loadActiveTabData(accessToken, 'docs');
      } else if (action.kind === 'create_slide') {
        const created = await createMinecraftPresentation(accessToken, action.title, action.body);
        setStatusMessage(`Презентация «${created.title}» создана в Google Презентациях!`);
        await loadActiveTabData(accessToken, 'slides');
      } else if (action.kind === 'create_task') {
        const created = await createGoogleTask(accessToken, action.taskListId, {
          title: action.title,
          notes: action.notes,
        });
        setNewTaskTitle('');
        setStatusMessage(`Задача «${created.title}» добавлена в Google Задачи!`);
        setTasks(await listTasksInList(accessToken, action.taskListId));
      } else if (action.kind === 'toggle_task') {
        await toggleGoogleTaskStatus(accessToken, action.taskListId, action.task.id, action.nextCompleted);
        setStatusMessage(
          action.nextCompleted
            ? `Задача «${action.task.title}» отмечена выполненной!`
            : `Задача «${action.task.title}» возвращена в работу.`,
        );
        setTasks(await listTasksInList(accessToken, action.taskListId));
      } else if (action.kind === 'delete_task') {
        await deleteGoogleTask(accessToken, action.taskListId, action.task.id);
        setStatusMessage(`Задача «${action.task.title}» удалена.`);
        setTasks(await listTasksInList(accessToken, action.taskListId));
      } else if (action.kind === 'send_chat') {
        await sendChatMessage(accessToken, action.space.name, action.text);
        setStatusMessage(`Сообщение отправлено в «${action.space.displayName}»!`);
        setChatMessages(await listChatMessages(accessToken, action.space.name));
      } else if (action.kind === 'create_form') {
        const created = await createMinecraftPollForm(accessToken, action.title, action.question, action.options);
        setOpenedForm(created);
        setFormResponses([]);
        setStatusMessage(`Google Форма «${created.title}» создана!`);
        await loadActiveTabData(accessToken, 'forms');
      } else if (action.kind === 'create_note') {
        const created = await createMinecraftNote(accessToken, action.title, action.body, keepApiAvailable);
        setStatusMessage(
          created.source === 'keep'
            ? `Заметка «${created.title}» сохранена в Google Keep!`
            : `Заметка «${created.title}» сохранена в Google Диске («Minecraft Миры»)!`,
        );
        await loadActiveTabData(accessToken, 'keep');
      } else if (action.kind === 'create_meet') {
        const space = await createMeetSpace(accessToken);
        setCreatedMeet(space);
        setStatusMessage(`Комната Google Meet создана: ${space.meetingCode || space.meetingUri}`);
      } else if (action.kind === 'create_contact') {
        const created = await createGoogleContact(accessToken, {
          givenName: action.givenName,
          email: action.email,
          phone: action.phone,
        });
        setNewContactName('');
        setNewContactEmail('');
        setNewContactPhone('');
        setStatusMessage(`Контакт «${created.displayName}» добавлен в Google Контакты!`);
        await loadActiveTabData(accessToken, 'contacts');
      } else if (action.kind === 'create_course') {
        const created = await createClassroomCourse(accessToken, {
          name: action.name,
          section: action.section,
          room: action.room,
        });
        setShowNewCourseForm(false);
        setSelectedCourseId(created.id);
        setStatusMessage(`Курс «${created.name}» создан в Google Классе!`);
        await loadActiveTabData(accessToken, 'classroom');
      } else if (action.kind === 'create_announcement') {
        await createCourseAnnouncement(
          accessToken,
          action.course.id,
          action.text,
          action.attachLink ? worldContext.inviteUrl : undefined,
        );
        setStatusMessage(`Объявление опубликовано в курсе «${action.course.name}»!`);
        setAnnouncements(await listCourseAnnouncements(accessToken, action.course.id));
      } else if (action.kind === 'delete_announcement') {
        await deleteCourseAnnouncement(accessToken, action.course.id, action.announcement.id);
        setStatusMessage('Объявление удалено из курса.');
        setAnnouncements(await listCourseAnnouncements(accessToken, action.course.id));
      } else if (action.kind === 'create_coursework') {
        const created = await createCourseWork(accessToken, action.course.id, {
          title: action.title,
          description: action.description,
          maxPoints: action.maxPoints,
          inviteUrl: action.attachLink ? worldContext.inviteUrl : undefined,
        });
        setStatusMessage(`Задание «${created.title}» опубликовано в Google Классе!`);
        setCourseWorkList(await listCourseWork(accessToken, action.course.id));
      } else if (action.kind === 'delete_coursework') {
        await deleteCourseWork(accessToken, action.course.id, action.work.id);
        setStatusMessage(`Задание «${action.work.title}» удалено из курса.`);
        setCourseWorkList(await listCourseWork(accessToken, action.course.id));
      } else if (action.kind === 'create_material') {
        const created = await createCourseWorkMaterial(
          accessToken,
          action.course.id,
          action.title,
          action.description,
          action.attachLink ? worldContext.inviteUrl : undefined,
        );
        setStatusMessage(`Материал «${created.title}» добавлен в курс «${action.course.name}»!`);
        setMaterialsList(await listCourseWorkMaterials(accessToken, action.course.id));
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const activeMeta = SERVICE_TABS.find((t) => t.id === activeTab) ?? SERVICE_TABS[0];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pendingConfirm) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Интеграции Google"
    >
      <div
        className="mc-panel-dark relative w-full max-w-[980px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="workspace-modal"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-3 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Интеграции · Сервисы Google
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">{activeMeta.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer shrink-0"
          >
            Закрыть
          </button>
        </div>

        {/* Top 3 Dedicated Full-View Google Apps */}
        <div className="grid grid-cols-3 gap-1.5 mb-1.5">
          <button
            type="button"
            data-testid="ws-tab-sheets"
            onClick={onOpenSheets}
            className="mc-btn inline-flex items-center justify-center gap-1.5 py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
          >
            {serviceTokens.sheets && <span className="w-1.5 h-1.5 bg-[#4ade80] shrink-0" />}
            Таблицы
          </button>
          <button
            type="button"
            data-testid="ws-tab-gmail"
            onClick={onOpenGmail}
            className="mc-btn inline-flex items-center justify-center gap-1.5 py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
          >
            {serviceTokens.gmail && <span className="w-1.5 h-1.5 bg-[#4ade80] shrink-0" />}
            Gmail
          </button>
          <button
            type="button"
            data-testid="ws-tab-maps"
            onClick={onOpenMaps}
            className="mc-btn inline-flex items-center justify-center gap-1.5 py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
          >
            <span className="w-1.5 h-1.5 bg-[#38bdf8] shrink-0" />
            Google Карты
          </button>
        </div>

        {/* 10 Inline Workspace Services (2x5 Balanced Grid) */}
        <div
          className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 mb-3"
          role="tablist"
          aria-label="Интеграции Google"
        >
          {SERVICE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              data-testid={`ws-tab-${tab.id}`}
              onClick={() => {
                setActiveTab(tab.id);
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              className={`${
                activeTab === tab.id ? 'mc-btn-primary' : 'mc-btn'
              } inline-flex items-center justify-center gap-1.5 py-1.5 px-2 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
            >
              {serviceTokens[tab.id] && <span className="w-1.5 h-1.5 bg-[#4ade80] shrink-0" />}
              {tab.label}
            </button>
          ))}
        </div>

        {errorMessage && (
          <div className="mb-3 bg-[#7f1d1d]/80 border-2 border-[#ef4444] px-3 py-2 text-xs text-[#fecaca] break-words">
            <div>{errorMessage}</div>
            {chatSetupRequired && (
              <div className="mt-1.5 text-[11px] text-[#fde68a]">
                Для Google Chat нужен аккаунт Google Workspace (Business/Enterprise) и включённая конфигурация Chat App в Google Cloud Console:{' '}
                <a
                  href={CHAT_CONSOLE_CONFIG_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-white"
                >
                  Открыть настройки Chat API
                </a>
              </div>
            )}
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 bg-[#14532d]/80 border-2 border-[#22c55e] px-3 py-2 text-xs text-[#dcfce7]">
            {statusMessage}
          </div>
        )}

        {!accessToken ? (
          <div className="bg-[#1e293b]/90 border-2 border-[#60a5fa]/60 p-5 flex flex-col items-center gap-3.5 text-center">
            <div className="font-pixel text-xs text-[#93c5fd]">{activeServiceLabel}</div>
            <div className="text-xs text-[#e2e8f0] leading-relaxed max-w-[540px]">
              Для «{activeServiceLabel}» используется отдельный вход. Запрашиваются только разрешения этого сервиса — без подключения остальных сервисов Google.
            </div>
            <GoogleSignInButton
              testId="workspace-google-signin-btn"
              label={`Войти в ${activeServiceLabel}`}
              loading={signingIn}
              onClick={() => void handleGoogleSignIn()}
            />
          </div>
        ) : (
          <>
            {/* Connected Service Bar */}
            <div className="mb-3 bg-[#1e293b]/80 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#22c55e] shrink-0" />
                <span className="text-[#e2e8f0] truncate">
                  {activeServiceLabel}: <strong className="text-white">{authUser?.email || authUser?.displayName || 'Подключено'}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadActiveTabData(accessToken, activeTab)}
                  className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                >
                  {loading ? '...' : 'Обновить'}
                </button>
                <button
                  type="button"
                  data-testid="workspace-disconnect-service-btn"
                  onClick={handleDisconnectService}
                  className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer"
                >
                  Отключить
                </button>
              </div>
            </div>

            {/* ================= 1. GOOGLE CALENDAR ================= */}
            {activeTab === 'calendar' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
                  <div className="font-pixel text-xs text-[#60a5fa]">Запланировать игру в Google Календаре</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={eventTitle}
                      onChange={(e) => setEventTitle(e.target.value)}
                      placeholder="Название события..."
                      aria-label="Название события"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="datetime-local"
                      value={eventStartLocal}
                      onChange={(e) => setEventStartLocal(e.target.value)}
                      aria-label="Дата и время начала"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={eventDuration}
                        onChange={(e) => setEventDuration(Number(e.target.value))}
                        aria-label="Длительность"
                        className="bg-[#111318] border border-white/20 px-2 py-1.5 text-xs text-white flex-1"
                      >
                        <option value={30}>30 мин</option>
                        <option value={60}>1 час</option>
                        <option value={120}>2 часа</option>
                      </select>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'create_event',
                            summary: eventTitle,
                            description: `Сид: ${worldContext.seed}\nКомната: ${worldContext.roomId}\nСсылка: ${worldContext.inviteUrl}`,
                            startIso: new Date(eventStartLocal).toISOString(),
                            durationMinutes: eventDuration,
                          })
                        }
                        className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                      >
                        Создать
                      </button>
                    </div>
                  </div>
                </div>

                <div className="max-h-[260px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {loading && events.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8]">Загрузка событий...</div>
                  ) : events.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      Ближайших событий не найдено.
                    </div>
                  ) : (
                    events.map((ev) => (
                      <div
                        key={ev.id}
                        className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{ev.summary}</div>
                          <div className="text-[10px] text-[#94a3b8]">
                            {formatDateTimeRu(ev.start)} — {formatDateTimeRu(ev.end)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingConfirm({ kind: 'delete_event', event: ev })}
                          className="mc-btn px-2.5 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer shrink-0"
                        >
                          Удалить
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 2. GOOGLE DOCS ================= */}
            {activeTab === 'docs' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={docTitleInput}
                    onChange={(e) => setDocTitleInput(e.target.value)}
                    placeholder="Название Google Документа..."
                    aria-label="Название Google Документа"
                    className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'create_doc',
                        title: docTitleInput,
                        body: buildMinecraftChronicleText(worldContext),
                      })
                    }
                    className="mc-btn-primary px-3.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    Создать хронику мира
                  </button>
                </div>

                {openedDoc && (
                  <div className="bg-[#141821] border border-[#60a5fa]/60 p-3">
                    <div className="flex justify-between items-center mb-1.5">
                      <span className="font-pixel text-xs text-[#93c5fd]">{openedDoc.title}</span>
                      <button
                        type="button"
                        onClick={() => setOpenedDoc(null)}
                        className="mc-btn px-2 py-0.5 font-pixel text-[10px] cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs text-[#e2e8f0] max-h-[150px] overflow-y-auto">
                      {openedDoc.text || '(Пустой документ)'}
                    </pre>
                  </div>
                )}

                <div className="max-h-[240px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {docsList.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка документов...' : 'Документы не найдены. Создайте хронику мира выше.'}
                    </div>
                  ) : (
                    docsList.map((doc) => (
                      <div
                        key={doc.id}
                        className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-white truncate">{doc.name}</div>
                          <div className="text-[10px] text-[#94a3b8]">Изм.: {formatDateTimeRu(doc.modifiedTime)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void getGoogleDocContent(accessToken, doc.id)
                              .then((res) => setOpenedDoc({ title: res.title, text: res.text }))
                              .catch(handleApiError)
                          }
                          className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer shrink-0"
                        >
                          Читать
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 3. GOOGLE SLIDES ================= */}
            {activeTab === 'slides' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={slideTitleInput}
                    onChange={(e) => setSlideTitleInput(e.target.value)}
                    placeholder="Название презентации..."
                    aria-label="Название презентации"
                    className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'create_slide',
                        title: slideTitleInput,
                        body: buildMinecraftChronicleText(worldContext),
                      })
                    }
                    className="mc-btn-primary px-3.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    Создать презентацию мира
                  </button>
                </div>

                {openedPres && (
                  <div className="bg-[#141821] border border-[#f59e0b]/60 p-3">
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-pixel text-xs text-[#fde047]">
                        {openedPres.title} (слайдов: {openedPres.slides.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenedPres(null)}
                        className="mc-btn px-2 py-0.5 font-pixel text-[10px] cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-[150px] overflow-y-auto">
                      {openedPres.slides.map((s) => (
                        <div key={s.objectId} className="bg-[#1e2433] px-2.5 py-1.5 text-xs text-[#e2e8f0]">
                          <strong className="text-[#fde047]">Слайд {s.index}:</strong> {s.previewText}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="max-h-[240px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {slidesList.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка презентаций...' : 'Презентации не найдены.'}
                    </div>
                  ) : (
                    slidesList.map((pres) => (
                      <div
                        key={pres.id}
                        className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-white truncate">{pres.name}</div>
                          <div className="text-[10px] text-[#94a3b8]">Изм.: {formatDateTimeRu(pres.modifiedTime)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void getPresentationOverview(accessToken, pres.id)
                              .then((res) => setOpenedPres({ title: res.title, slides: res.slides }))
                              .catch(handleApiError)
                          }
                          className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer shrink-0"
                        >
                          Слайды
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 4. GOOGLE TASKS ================= */}
            {activeTab === 'tasks' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-pixel text-xs text-[#38bdf8]">Список целей Google Задач</span>
                    {taskLists.length > 0 && (
                      <select
                        value={selectedTaskListId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedTaskListId(id);
                          void listTasksInList(accessToken, id).then(setTasks).catch(handleApiError);
                        }}
                        aria-label="Список задач"
                        className="bg-[#111318] border border-white/20 px-2 py-1 text-xs text-white"
                      >
                        {taskLists.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder="Новая цель (напр. Построить ферму пшеницы)..."
                      aria-label="Новая задача"
                      className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={!selectedTaskListId || !newTaskTitle.trim() || busyAction !== null}
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'create_task',
                          taskListId: selectedTaskListId,
                          title: newTaskTitle.trim(),
                          notes: `Мир Minecraft: ${worldContext.seed} (X ${Math.round(worldContext.x)}, Y ${Math.round(worldContext.y)}, Z ${Math.round(worldContext.z)})`,
                        })
                      }
                      className="mc-btn-primary px-3.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      + Добавить задачу
                    </button>
                  </div>
                </div>

                <div className="max-h-[250px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {tasks.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка задач...' : 'Список задач пуст.'}
                    </div>
                  ) : (
                    tasks.map((task) => {
                      const done = task.status === 'completed';
                      return (
                        <div
                          key={task.id}
                          className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className={`text-xs ${done ? 'line-through text-[#94a3b8]' : 'text-white'}`}>
                              {task.title}
                            </div>
                            {task.notes && <div className="text-[10px] text-[#94a3b8] truncate">{task.notes}</div>}
                          </div>
                          <div className="flex gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'toggle_task',
                                  taskListId: selectedTaskListId,
                                  task,
                                  nextCompleted: !done,
                                })
                              }
                              className="mc-btn px-2 py-1 font-pixel text-[10px] cursor-pointer"
                            >
                              {done ? 'Вернуть' : 'Готово'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'delete_task',
                                  taskListId: selectedTaskListId,
                                  task,
                                })
                              }
                              className="mc-btn px-2 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer"
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* ================= 5. GOOGLE CHAT ================= */}
            {activeTab === 'chat' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#1e293b]/70 border border-white/15 px-3 py-2 text-[11px] text-[#cbd5e1]">
                  Google Chat API поддерживает аккаунты Google Workspace (Business/Enterprise) с настроенным Chat-приложением в{' '}
                  <a href={CHAT_CONSOLE_CONFIG_URL} target="_blank" rel="noopener noreferrer" className="underline text-[#38bdf8]">
                    Google Cloud Console
                  </a>
                  .
                </div>

                {chatSpaces.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedSpace?.name || ''}
                        onChange={(e) => {
                          const found = chatSpaces.find((s) => s.name === e.target.value) ?? null;
                          setSelectedSpace(found);
                          if (found) {
                            void listChatMessages(accessToken, found.name)
                              .then(setChatMessages)
                              .catch(handleApiError);
                          }
                        }}
                        aria-label="Пространство Google Chat"
                        className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                      >
                        {chatSpaces.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.displayName} ({s.spaceType})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={chatText}
                        onChange={(e) => setChatText(e.target.value)}
                        placeholder="Сообщение в Google Chat..."
                        aria-label="Сообщение в Google Chat"
                        className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={!selectedSpace || !chatText.trim()}
                        onClick={() =>
                          selectedSpace &&
                          setPendingConfirm({ kind: 'send_chat', space: selectedSpace, text: chatText })
                        }
                        className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer"
                      >
                        Отправить
                      </button>
                    </div>

                    <div className="max-h-[200px] overflow-y-auto flex flex-col gap-1.5">
                      {chatMessages.map((m) => (
                        <div key={m.name} className="bg-[#1a1d24] border border-white/10 px-3 py-1.5 text-xs">
                          <span className="text-[#4ade80] font-semibold">{m.senderName}: </span>
                          <span className="text-[#e2e8f0]">{m.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= 6. GOOGLE FORMS ================= */}
            {activeTab === 'forms' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
                  <div className="font-pixel text-xs text-[#c084fc]">Создать опрос в Google Формах</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={formTitleInput}
                      onChange={(e) => setFormTitleInput(e.target.value)}
                      placeholder="Название формы..."
                      aria-label="Название формы"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={formQuestionInput}
                      onChange={(e) => setFormQuestionInput(e.target.value)}
                      placeholder="Вопрос..."
                      aria-label="Вопрос формы"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={formOptionsInput}
                      onChange={(e) => setFormOptionsInput(e.target.value)}
                      placeholder="Варианты через запятую..."
                      aria-label="Варианты ответа"
                      className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'create_form',
                          title: formTitleInput,
                          question: formQuestionInput,
                          options: formOptionsInput.split(',').map((s) => s.trim()).filter(Boolean),
                        })
                      }
                      className="mc-btn-primary px-3.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                    >
                      Создать форму
                    </button>
                  </div>
                </div>

                {openedForm && (
                  <div className="bg-[#141821] border border-[#c084fc]/60 p-3 flex flex-col gap-1.5 text-xs">
                    <div className="flex justify-between items-center">
                      <strong className="text-[#e9d5ff]">{openedForm.title}</strong>
                      <button
                        type="button"
                        onClick={() => setOpenedForm(null)}
                        className="mc-btn px-2 py-0.5 font-pixel text-[10px] cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="text-[11px] text-[#94a3b8]">
                      Вопросов: {openedForm.questions.length} · Ответов: {formResponses.length}
                    </div>
                    <div className="text-[11px] text-[#38bdf8] break-all">
                      Ссылка для прохождения: {openedForm.responderUri}
                    </div>
                  </div>
                )}

                <div className="max-h-[210px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {formsList.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка форм...' : 'Формы не найдены.'}
                    </div>
                  ) : (
                    formsList.map((f) => (
                      <div
                        key={f.id}
                        className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-white truncate">{f.name}</div>
                          <div className="text-[10px] text-[#94a3b8]">Изм.: {formatDateTimeRu(f.modifiedTime)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void Promise.all([
                              getGoogleForm(accessToken, f.id),
                              listFormResponses(accessToken, f.id),
                            ])
                              .then(([detail, responses]) => {
                                setOpenedForm(detail);
                                setFormResponses(responses);
                              })
                              .catch(handleApiError)
                          }
                          className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer shrink-0"
                        >
                          Ответы
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 7. GOOGLE KEEP / NOTES ================= */}
            {activeTab === 'keep' && (
              <div className="flex flex-col gap-3">
                {!keepApiAvailable && (
                  <div className="bg-[#1e293b]/70 border border-[#f59e0b]/40 px-3 py-2 text-[11px] text-[#fde68a]">
                    Примечание: официальный Google Keep API доступен только корпоративным аккаунтам Google Workspace с делегированием домена. Для личных @gmail.com заметки автоматически синхронизируются с вашей папкой «Minecraft Миры» в Google Диске!
                  </div>
                )}

                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
                  <input
                    type="text"
                    value={noteTitleInput}
                    onChange={(e) => setNoteTitleInput(e.target.value)}
                    placeholder="Заголовок заметки..."
                    aria-label="Заголовок заметки"
                    className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                  />
                  <textarea
                    value={noteBodyInput}
                    onChange={(e) => setNoteBodyInput(e.target.value)}
                    rows={3}
                    placeholder="Текст заметки (координаты, рецепты, идеи построек)..."
                    aria-label="Текст заметки"
                    className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'create_note',
                          title: noteTitleInput,
                          body: noteBodyInput,
                        })
                      }
                      className="mc-btn-primary px-3.5 py-1.5 font-pixel text-[10px] cursor-pointer"
                    >
                      Сохранить заметку
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[210px] overflow-y-auto pr-1">
                  {notes.length === 0 ? (
                    <div className="col-span-full text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка заметок...' : 'Заметок пока нет.'}
                    </div>
                  ) : (
                    notes.map((n) => (
                      <div key={n.id} className="bg-[#2a2515] border border-[#eab308]/50 p-2.5 flex flex-col gap-1">
                        <div className="font-pixel text-[11px] text-[#fde047] truncate">{n.title}</div>
                        <div className="text-xs text-[#fef9c3] whitespace-pre-wrap break-words line-clamp-4">
                          {n.body}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 8. GOOGLE MEET ================= */}
            {activeTab === 'meet' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-pixel text-xs text-[#2dd4bf]">Голосовая комната Google Meet</div>
                    <div className="text-[11px] text-[#cbd5e1]">
                      Создайте мгновенную встречу Google Meet для голосового общения во время кооператива
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setPendingConfirm({ kind: 'create_meet' })}
                    className="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    + Создать Meet
                  </button>
                </div>

                {createdMeet && (
                  <div className="bg-[#134e4a]/50 border-2 border-[#2dd4bf] p-3 flex flex-col gap-2">
                    <div className="font-pixel text-xs text-[#99f6e4]">
                      Комната готова · Код: {createdMeet.meetingCode || 'Meet'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="flex-1 bg-[#0f172a] px-2.5 py-1.5 text-xs text-[#5eead4] break-all">
                        {createdMeet.meetingUri}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyTextSafe(createdMeet.meetingUri)}
                        className="mc-btn px-3 py-1.5 font-pixel text-[10px] cursor-pointer"
                      >
                        {copiedMeetUrl ? 'Скопировано!' : 'Копировать'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="max-h-[220px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  <div className="text-[11px] text-[#94a3b8]">История конференций Google Meet:</div>
                  {meetRecords.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка истории встреч...' : 'Завершённых встреч пока нет.'}
                    </div>
                  ) : (
                    meetRecords.map((rec) => (
                      <div key={rec.name} className="bg-[#1a1d24] border border-white/10 px-3 py-2 text-xs">
                        <div className="text-white truncate">{rec.name}</div>
                        <div className="text-[10px] text-[#94a3b8]">
                          Начало: {formatDateTimeRu(rec.startTime)} · Конец: {formatDateTimeRu(rec.endTime)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 9. GOOGLE CONTACTS ================= */}
            {activeTab === 'contacts' && (
              <div className="flex flex-col gap-3">
                <div className="bg-[#23262e] border-2 border-black/60 p-3 flex flex-col gap-2">
                  <div className="font-pixel text-xs text-[#60a5fa]">Добавить союзника в Google Контакты</div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Имя..."
                      aria-label="Имя контакта"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="email"
                      value={newContactEmail}
                      onChange={(e) => setNewContactEmail(e.target.value)}
                      placeholder="Email..."
                      aria-label="Email контакта"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="tel"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      placeholder="Телефон..."
                      aria-label="Телефон контакта"
                      className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={!newContactName.trim() || busyAction !== null}
                      onClick={() =>
                        setPendingConfirm({
                          kind: 'create_contact',
                          givenName: newContactName.trim(),
                          email: newContactEmail.trim(),
                          phone: newContactPhone.trim(),
                        })
                      }
                      className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                    >
                      + Добавить
                    </button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadActiveTabData(accessToken, 'contacts');
                    }}
                    placeholder="Поиск контактов по имени или email..."
                    aria-label="Поиск контактов"
                    className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void loadActiveTabData(accessToken, 'contacts')}
                    className="mc-btn px-3 py-1.5 font-pixel text-[10px] cursor-pointer"
                  >
                    Найти
                  </button>
                </div>

                <div className="max-h-[210px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                  {contacts.length === 0 ? (
                    <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading ? 'Загрузка контактов...' : 'Контакты не найдены.'}
                    </div>
                  ) : (
                    contacts.map((c, idx) => (
                      <div
                        key={c.resourceName || idx}
                        className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{c.displayName}</div>
                          <div className="text-[10px] text-[#94a3b8] truncate">
                            {[c.email, c.phone, c.organization].filter(Boolean).join(' · ') || 'Нет доп. данных'}
                          </div>
                        </div>
                        {c.email && onOpenGmailWithRecipient && (
                          <button
                            type="button"
                            onClick={() => onOpenGmailWithRecipient(c.email)}
                            className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer shrink-0"
                          >
                            Пригласить
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ================= 10. GOOGLE CLASSROOM ================= */}
            {activeTab === 'classroom' && (() => {
              const selectedCourse = courses.find((c) => c.id === selectedCourseId) || null;
              return (
                <div className="flex flex-col gap-3">
                  {/* Course selector + Create course toggle */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedCourseId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setSelectedCourseId(nextId);
                        if (nextId && accessToken) {
                          setLoading(true);
                          void Promise.all([
                            listCourseAnnouncements(accessToken, nextId).catch(() => []),
                            listCourseWork(accessToken, nextId).catch(() => []),
                            listCourseWorkMaterials(accessToken, nextId).catch(() => []),
                            listCourseStudents(accessToken, nextId).catch(() => []),
                          ])
                            .then(([anns, works, mats, studs]) => {
                              setAnnouncements(anns);
                              setCourseWorkList(works);
                              setMaterialsList(mats);
                              setStudentsList(studs);
                            })
                            .catch(handleApiError)
                            .finally(() => setLoading(false));
                        }
                      }}
                      aria-label="Выбрать курс Google Класса"
                      className="flex-1 min-w-[200px] bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                    >
                      {courses.length === 0 ? (
                        <option value="">Курсов Google Класса не найдено</option>
                      ) : (
                        courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.section ? ` — ${c.section}` : ''} ({c.courseState})
                          </option>
                        ))
                      )}
                    </select>

                    {selectedCourse?.enrollmentCode && (
                      <span className="bg-[#1e293b] border border-[#38bdf8]/40 px-2.5 py-1 text-[11px] text-[#7dd3fc] font-mono-num">
                        Код: {selectedCourse.enrollmentCode}
                      </span>
                    )}

                    {(() => {
                      const safeCourseUrl = sanitizeExternalUrl(selectedCourse?.alternateLink, ['google.com']);
                      return safeCourseUrl ? (
                        <a
                          href={safeCourseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mc-btn px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                        >
                          Открыть класс
                        </a>
                      ) : null;
                    })()}

                    <button
                      type="button"
                      onClick={() => setShowNewCourseForm((v) => !v)}
                      className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                    >
                      {showNewCourseForm ? 'Скрыть форму' : '+ Новый курс'}
                    </button>
                  </div>

                  {/* Create Course Inline Card */}
                  {showNewCourseForm && (
                    <div className="bg-[#23262e] border-2 border-[#22c55e]/50 p-3 flex flex-col gap-2">
                      <div className="font-pixel text-xs text-[#4ade80]">Создать новый курс в Google Классе</div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={newCourseName}
                          onChange={(e) => setNewCourseName(e.target.value)}
                          placeholder="Название курса..."
                          aria-label="Название курса"
                          className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={newCourseSection}
                          onChange={(e) => setNewCourseSection(e.target.value)}
                          placeholder="Раздел / группа..."
                          aria-label="Раздел курса"
                          className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={!newCourseName.trim() || busyAction !== null}
                          onClick={() =>
                            setPendingConfirm({
                              kind: 'create_course',
                              name: newCourseName.trim(),
                              section: newCourseSection.trim(),
                              room: worldContext.roomId,
                            })
                          }
                          className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                        >
                          Создать курс
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Selected Course Sub-Tabs */}
                  {selectedCourse ? (
                    <>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            ['announcements', `Объявления (${announcements.length})`],
                            ['coursework', `Задания (${courseWorkList.length})`],
                            ['materials', `Материалы (${materialsList.length})`],
                            ['students', `Ученики (${studentsList.length})`],
                          ] as const
                        ).map(([sub, label]) => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => setClassroomSubTab(sub)}
                            className={`${
                              classroomSubTab === sub ? 'mc-btn-primary' : 'mc-btn'
                            } py-1.5 px-2 font-pixel text-[10px] cursor-pointer truncate`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {classroomSubTab === 'announcements' && (
                        <div className="flex flex-col gap-2">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={announcementText}
                              onChange={(e) => setAnnouncementText(e.target.value)}
                              placeholder="Текст объявления для курса..."
                              aria-label="Текст объявления"
                              className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                            />
                            <button
                              type="button"
                              disabled={!announcementText.trim() || busyAction !== null}
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'create_announcement',
                                  course: selectedCourse,
                                  text: announcementText.trim(),
                                  attachLink: true,
                                })
                              }
                              className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                            >
                              Опубликовать
                            </button>
                          </div>
                          <div className="max-h-[190px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                            {announcements.length === 0 ? (
                              <div className="text-center py-4 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                                Объявлений в этом курсе пока нет.
                              </div>
                            ) : (
                              announcements.map((a) => (
                                <div
                                  key={a.id}
                                  className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-start justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs text-white whitespace-pre-wrap break-words">{a.text}</div>
                                    <div className="text-[10px] text-[#94a3b8] mt-0.5">
                                      {formatDateTimeRu(a.updateTime)}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingConfirm({
                                        kind: 'delete_announcement',
                                        course: selectedCourse,
                                        announcement: a,
                                      })
                                    }
                                    className="mc-btn px-2 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer shrink-0"
                                  >
                                    Удалить
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {classroomSubTab === 'coursework' && (
                        <div className="flex flex-col gap-2">
                          <div className="bg-[#23262e] border border-white/10 p-2.5 flex flex-col gap-2">
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <input
                                type="text"
                                value={assignmentTitle}
                                onChange={(e) => setAssignmentTitle(e.target.value)}
                                placeholder="Название задания..."
                                aria-label="Название задания"
                                className="sm:col-span-2 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                              />
                              <input
                                type="number"
                                min={1}
                                max={1000}
                                value={assignmentPoints}
                                onChange={(e) => setAssignmentPoints(Number(e.target.value) || 100)}
                                aria-label="Макс. баллов"
                                className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                              />
                              <button
                                type="button"
                                disabled={!assignmentTitle.trim() || busyAction !== null}
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: 'create_coursework',
                                    course: selectedCourse,
                                    title: assignmentTitle.trim(),
                                    description: assignmentDesc.trim(),
                                    maxPoints: assignmentPoints,
                                    attachLink: true,
                                  })
                                }
                                className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                              >
                                + Задание
                              </button>
                            </div>
                            <input
                              type="text"
                              value={assignmentDesc}
                              onChange={(e) => setAssignmentDesc(e.target.value)}
                              placeholder="Инструкции к заданию..."
                              aria-label="Описание задания"
                              className="bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                            />
                          </div>

                          <div className="max-h-[160px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                            {courseWorkList.length === 0 ? (
                              <div className="text-center py-4 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                                Заданий в этом курсе пока нет.
                              </div>
                            ) : (
                              courseWorkList.map((w) => (
                                <div
                                  key={w.id}
                                  className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium text-white truncate">{w.title}</div>
                                    <div className="text-[10px] text-[#94a3b8] truncate">
                                      {[
                                        w.maxPoints ? `${w.maxPoints} б.` : '',
                                        w.dueDateLabel ? `Срок: ${w.dueDateLabel}` : '',
                                        w.description,
                                      ]
                                        .filter(Boolean)
                                        .join(' · ') || 'Без описания'}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {(() => {
                                      const safeWorkUrl = sanitizeExternalUrl(w.alternateLink, ['google.com']);
                                      return safeWorkUrl ? (
                                        <a
                                          href={safeWorkUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="mc-btn px-2 py-1 font-pixel text-[10px]"
                                        >
                                          Открыть
                                        </a>
                                      ) : null;
                                    })()}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingConfirm({
                                          kind: 'delete_coursework',
                                          course: selectedCourse,
                                          work: w,
                                        })
                                      }
                                      className="mc-btn px-2 py-1 font-pixel text-[10px] text-[#fca5a5] cursor-pointer"
                                    >
                                      Удалить
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {classroomSubTab === 'materials' && (
                        <div className="flex flex-col gap-2">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={materialTitle}
                              onChange={(e) => setMaterialTitle(e.target.value)}
                              placeholder="Название учебного материала..."
                              aria-label="Название материала"
                              className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white"
                            />
                            <button
                              type="button"
                              disabled={!materialTitle.trim() || busyAction !== null}
                              onClick={() =>
                                setPendingConfirm({
                                  kind: 'create_material',
                                  course: selectedCourse,
                                  title: materialTitle.trim(),
                                  description: buildMinecraftChronicleText(worldContext),
                                  attachLink: true,
                                })
                              }
                              className="mc-btn-primary px-3 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                            >
                              Добавить хронику
                            </button>
                          </div>
                          <div className="max-h-[190px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                            {materialsList.length === 0 ? (
                              <div className="text-center py-4 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                                Учебных материалов пока нет.
                              </div>
                            ) : (
                              materialsList.map((m) => (
                                <div
                                  key={m.id}
                                  className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-medium text-white truncate">{m.title}</div>
                                    <div className="text-[10px] text-[#94a3b8] truncate">
                                      {m.description || formatDateTimeRu(m.updateTime)}
                                    </div>
                                  </div>
                                  {(() => {
                                    const safeMatUrl = sanitizeExternalUrl(m.alternateLink, ['google.com']);
                                    return safeMatUrl ? (
                                      <a
                                        href={safeMatUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mc-btn px-2 py-1 font-pixel text-[10px] shrink-0"
                                      >
                                        Открыть
                                      </a>
                                    ) : null;
                                  })()}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {classroomSubTab === 'students' && (
                        <div className="max-h-[220px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                          {studentsList.length === 0 ? (
                            <div className="text-center py-5 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                              Список учеников пуст или доступен только преподавателю курса.
                            </div>
                          ) : (
                            studentsList.map((st) => (
                              <div
                                key={st.userId}
                                className="bg-[#1a1d24] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-white truncate">{st.fullName}</div>
                                  <div className="text-[10px] text-[#94a3b8] truncate">
                                    {st.emailAddress || `ID: ${st.userId}`}
                                  </div>
                                </div>
                                {st.emailAddress && onOpenGmailWithRecipient && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenGmailWithRecipient(st.emailAddress)}
                                    className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer shrink-0"
                                  >
                                    Написать
                                  </button>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-center py-6 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                      {loading
                        ? 'Загрузка курсов Google Класса...'
                        : 'У вас пока нет курсов Google Класса. Нажмите «+ Новый курс», чтобы создать учебный мир Minecraft.'}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}

        {/* Mandatory Explicit Confirmation Modal before ANY mutating/destructive Workspace action */}
        {pendingConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="Подтверждение действия Google Workspace"
            data-testid="workspace-confirm-dialog"
          >
            <div className="mc-panel-dark w-full max-w-[450px] p-4 border-2 border-[#f59e0b] text-white">
              <h3 className="font-pixel text-sm text-[#fde047] mb-2">Подтвердите действие</h3>
              <p className="text-xs text-[#e2e8f0] leading-relaxed mb-4 break-words">
                {pendingConfirm.kind === 'create_event' &&
                  `Создать событие «${pendingConfirm.summary}» в вашем Google Календаре?`}
                {pendingConfirm.kind === 'delete_event' &&
                  `Удалить событие «${pendingConfirm.event.summary}» из вашего Google Календаря?`}
                {pendingConfirm.kind === 'create_doc' &&
                  `Создать Google Документ «${pendingConfirm.title}» с хроникой текущего мира?`}
                {pendingConfirm.kind === 'create_slide' &&
                  `Создать презентацию «${pendingConfirm.title}» в Google Презентациях?`}
                {pendingConfirm.kind === 'create_task' &&
                  `Добавить задачу «${pendingConfirm.title}» в Google Задачи?`}
                {pendingConfirm.kind === 'toggle_task' &&
                  `Изменить статус задачи «${pendingConfirm.task.title}» в Google Задачах?`}
                {pendingConfirm.kind === 'delete_task' &&
                  `Удалить задачу «${pendingConfirm.task.title}» из Google Задач?`}
                {pendingConfirm.kind === 'send_chat' &&
                  `Отправить сообщение в Google Chat («${pendingConfirm.space.displayName}»)?`}
                {pendingConfirm.kind === 'create_form' &&
                  `Создать новую Google Форму «${pendingConfirm.title}»?`}
                {pendingConfirm.kind === 'create_note' &&
                  `Сохранить заметку «${pendingConfirm.title}» в ${keepApiAvailable ? 'Google Keep' : 'Google Диск'}?`}
                {pendingConfirm.kind === 'create_meet' &&
                  'Создать новую комнату видеосвязи Google Meet от имени вашего аккаунта?'}
                {pendingConfirm.kind === 'create_contact' &&
                  `Добавить контакт «${pendingConfirm.givenName}» в ваши Google Контакты?`}
                {pendingConfirm.kind === 'create_course' &&
                  `Создать новый курс «${pendingConfirm.name}» в Google Классе?`}
                {pendingConfirm.kind === 'create_announcement' &&
                  `Опубликовать объявление в курсе Google Класса «${pendingConfirm.course.name}»?`}
                {pendingConfirm.kind === 'delete_announcement' &&
                  `Удалить это объявление из курса «${pendingConfirm.course.name}»?`}
                {pendingConfirm.kind === 'create_coursework' &&
                  `Создать задание «${pendingConfirm.title}» в курсе «${pendingConfirm.course.name}»?`}
                {pendingConfirm.kind === 'delete_coursework' &&
                  `Удалить задание «${pendingConfirm.work.title}» из курса «${pendingConfirm.course.name}»?`}
                {pendingConfirm.kind === 'create_material' &&
                  `Добавить учебный материал «${pendingConfirm.title}» в курс «${pendingConfirm.course.name}»?`}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  data-testid="workspace-confirm-accept-btn"
                  onClick={() => void executeConfirmedAction()}
                  className="mc-btn-primary px-3.5 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  Подтвердить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
