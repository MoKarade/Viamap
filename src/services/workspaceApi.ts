export interface GmailTravelMessage {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
}

export interface DriveTravelFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface CalendarTravelEvent {
  id: string;
  summary: string;
  start: string;
  end?: string;
  location?: string;
  htmlLink?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  status: string;
  due?: string;
  notes?: string;
}

export interface ContactItem {
  resourceName: string;
  name: string;
  email?: string;
  phone?: string;
}

export interface ChatSpaceItem {
  name: string;
  displayName: string;
  spaceType?: string;
}

export class WorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function wsFetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? {'Content-Type': 'application/json'} : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw new WorkspaceAuthError('Session Google Workspace expirée. Veuillez vous reconnecter.', 401);
  }
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {raw: text};
  }
  if (!res.ok) {
    const msg = json?.error?.message || `Erreur Google API (${res.status})`;
    throw new WorkspaceAuthError(msg, res.status);
  }
  return json as T;
}

// 1. Gmail: search confirmations, tickets, and travel invoices
export async function searchTravelEmails(
  token: string,
  customQuery?: string,
): Promise<GmailTravelMessage[]> {
  const q =
    customQuery?.trim() ||
    '(confirmation OR réservation OR billet OR facture OR vol OR hotel OR train OR booking OR flight OR airbnb OR sncf)';
  const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12&q=${encodeURIComponent(q)}`;
  const list = await wsFetch<{messages?: Array<{id: string}>}>(listUrl, token);
  const ids = (list.messages ?? []).slice(0, 10);
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map(async ({id}) => {
      const safeId = encodeURIComponent(id);
      const msg = await wsFetch<any>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${safeId}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        token,
      );
      const headers: Array<{name: string; value: string}> = msg?.payload?.headers ?? [];
      const getHeader = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
      return {
        id: msg.id,
        subject: getHeader('Subject') || '(Sans objet)',
        from: getHeader('From') || '',
        date: getHeader('Date') || '',
        snippet: msg.snippet || '',
      };
    }),
  );
  return details;
}

// 2. Drive: travel files, Docs, Sheets, Slides, Forms, PDFs, GPX/Takeout
export async function searchTravelDriveFiles(
  token: string,
  filterType: 'all' | 'docs' | 'sheets' | 'slides' | 'forms' | 'pdf' = 'all',
  queryText = '',
): Promise<DriveTravelFile[]> {
  const clauses = ['trashed = false'];
  if (filterType === 'docs') clauses.push("mimeType = 'application/vnd.google-apps.document'");
  else if (filterType === 'sheets') clauses.push("mimeType = 'application/vnd.google-apps.spreadsheet'");
  else if (filterType === 'slides') clauses.push("mimeType = 'application/vnd.google-apps.presentation'");
  else if (filterType === 'forms') clauses.push("mimeType = 'application/vnd.google-apps.form'");
  else if (filterType === 'pdf') clauses.push("mimeType = 'application/pdf'");

  const trimmed = queryText.trim().replace(/'/g, "\\'");
  if (trimmed) {
    clauses.push(`name contains '${trimmed}'`);
  }

  const q = clauses.join(' and ');
  const url = `https://www.googleapis.com/drive/v3/files?pageSize=20&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)&q=${encodeURIComponent(q)}`;
  const data = await wsFetch<{files?: DriveTravelFile[]}>(url, token);
  return data.files ?? [];
}

// 3. Google Calendar: list & create trip events
export async function listUpcomingCalendarEvents(token: string): Promise<CalendarTravelEvent[]> {
  const now = new Date().toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&singleEvents=true&orderBy=startTime&maxResults=15`;
  const data = await wsFetch<{items?: any[]}>(url, token);
  return (data.items ?? []).map((item) => ({
    id: item.id,
    summary: item.summary || 'Événement sans titre',
    start: item.start?.dateTime || item.start?.date || '',
    end: item.end?.dateTime || item.end?.date || '',
    location: item.location || '',
    htmlLink: item.htmlLink,
  }));
}

export async function createCalendarTripEvent(
  token: string,
  payload: {summary: string; description: string; location: string; startDate: string; endDate: string},
): Promise<CalendarTravelEvent> {
  const start = payload.startDate || new Date().toISOString().slice(0, 10);
  const end = payload.endDate && payload.endDate >= start ? payload.endDate : start;
  const data = await wsFetch<any>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: payload.summary,
        description: payload.description,
        location: payload.location,
        start: {date: start},
        end: {date: end},
      }),
    },
  );
  return {
    id: data.id,
    summary: data.summary,
    start: data.start?.date || start,
    end: data.end?.date || end,
    location: data.location,
    htmlLink: data.htmlLink,
  };
}

export async function createCalendarTimedEvent(
  token: string,
  payload: {
    summary: string;
    description: string;
    location: string;
    dateIso: string;
    startTime?: string;
    durationMin: number;
  },
): Promise<CalendarTravelEvent> {
  const dateStr = payload.dateIso || new Date().toISOString().slice(0, 10);
  let startObj: {date?: string; dateTime?: string; timeZone?: string};
  let endObj: {date?: string; dateTime?: string; timeZone?: string};

  if (payload.startTime && /^\d{2}:\d{2}$/.test(payload.startTime)) {
    const [hh, mm] = payload.startTime.split(':').map(Number);
    const startDt = new Date(`${dateStr}T${payload.startTime}:00`);
    const endDt = new Date(startDt.getTime() + Math.max(15, payload.durationMin) * 60000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localIso = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
    const tz =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'
        : 'Europe/Paris';
    void hh;
    void mm;
    startObj = {dateTime: localIso(startDt), timeZone: tz};
    endObj = {dateTime: localIso(endDt), timeZone: tz};
  } else {
    startObj = {date: dateStr};
    endObj = {date: dateStr};
  }

  const data = await wsFetch<any>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: payload.summary,
        description: payload.description,
        location: payload.location,
        start: startObj,
        end: endObj,
      }),
    },
  );
  return {
    id: data.id,
    summary: data.summary,
    start: data.start?.dateTime || data.start?.date || dateStr,
    end: data.end?.dateTime || data.end?.date || dateStr,
    location: data.location,
    htmlLink: data.htmlLink,
  };
}

// 4. Google Tasks: list & add checklist tasks
export async function listGoogleTasks(token: string): Promise<TaskItem[]> {
  const data = await wsFetch<{items?: TaskItem[]}>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks?maxResults=25&showCompleted=true',
    token,
  );
  return data.items ?? [];
}

export async function createGoogleTask(
  token: string,
  title: string,
  notes?: string,
): Promise<TaskItem> {
  return wsFetch<TaskItem>(
    'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks',
    token,
    {
      method: 'POST',
      body: JSON.stringify({title, ...(notes ? {notes} : {})}),
    },
  );
}

// 5. Google Docs: export trip itinerary & notes to a new Google Doc
export async function exportTripToGoogleDoc(
  token: string,
  title: string,
  bodyText: string,
): Promise<{documentId: string; url: string}> {
  const doc = await wsFetch<{documentId: string}>(
    'https://docs.googleapis.com/v1/documents',
    token,
    {
      method: 'POST',
      body: JSON.stringify({title}),
    },
  );
  const safeId = encodeURIComponent(doc.documentId);
  await wsFetch(
    `https://docs.googleapis.com/v1/documents/${safeId}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [{insertText: {location: {index: 1}, text: bodyText}}],
      }),
    },
  );
  return {
    documentId: doc.documentId,
    url: `https://docs.google.com/document/d/${safeId}/edit`,
  };
}

// 6. Google Sheets: export trip budget & expenses to a new Spreadsheet
export async function exportBudgetToGoogleSheet(
  token: string,
  title: string,
  rows: string[][],
): Promise<{spreadsheetId: string; url: string}> {
  const sheet = await wsFetch<{spreadsheetId: string; spreadsheetUrl: string}>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    token,
    {
      method: 'POST',
      body: JSON.stringify({properties: {title}}),
    },
  );
  const safeId = encodeURIComponent(sheet.spreadsheetId);
  await wsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/A1:append?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({values: rows}),
    },
  );
  return {
    spreadsheetId: sheet.spreadsheetId,
    url: sheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${safeId}/edit`,
  };
}

// 7. Google Meet: create a trip planning meeting space
export async function createTripMeetSpace(token: string): Promise<{meetingUri: string; name: string}> {
  const space = await wsFetch<{meetingUri?: string; name: string}>(
    'https://meet.googleapis.com/v2/spaces',
    token,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
  );
  return {
    name: space.name,
    meetingUri: space.meetingUri || '',
  };
}

// 8. Google Contacts (People API)
export async function listTravelContacts(token: string): Promise<ContactItem[]> {
  const data = await wsFetch<{connections?: any[]}>(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers&pageSize=25',
    token,
  );
  return (data.connections ?? []).map((c) => ({
    resourceName: c.resourceName,
    name: c.names?.[0]?.displayName || 'Contact sans nom',
    email: c.emailAddresses?.[0]?.value,
    phone: c.phoneNumbers?.[0]?.value,
  }));
}

// 9. Google Forms: read responses summary for a given Form ID
export async function getGoogleFormSummary(
  token: string,
  formId: string,
): Promise<{title: string; questionCount: number; responseCount: number}> {
  const safeId = encodeURIComponent(formId.trim());
  const [form, responses] = await Promise.all([
    wsFetch<any>(`https://forms.googleapis.com/v1/forms/${safeId}`, token),
    wsFetch<any>(`https://forms.googleapis.com/v1/forms/${safeId}/responses`, token),
  ]);
  return {
    title: form?.info?.title || 'Formulaire Google',
    questionCount: Array.isArray(form?.items) ? form.items.length : 0,
    responseCount: Array.isArray(responses?.responses) ? responses.responses.length : 0,
  };
}

// 10. Google Chat: list spaces (requires Business/Enterprise + Console Chat app config)
export async function listGoogleChatSpaces(token: string): Promise<ChatSpaceItem[]> {
  const data = await wsFetch<{spaces?: ChatSpaceItem[]}>(
    'https://chat.googleapis.com/v1/spaces?pageSize=15',
    token,
  );
  return data.spaces ?? [];
}
