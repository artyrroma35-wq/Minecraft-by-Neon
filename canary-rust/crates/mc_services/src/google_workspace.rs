//! Pure Rust typed REST request/response specifications, OAuth2 token lifecycle, and pagination
//! client for all 10 Google Workspace services ported 1:1 from `src/services/googleWorkspace.ts` (1,401 lines).
//!
//! Covers: Drive, Docs, Sheets, Slides, Calendar, Gmail, Tasks, Contacts (People), Classroom, Chat.

use std::collections::BTreeMap;

/// All 10 supported Google Workspace services.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WorkspaceService {
    Drive,
    Docs,
    Sheets,
    Slides,
    Calendar,
    Gmail,
    Tasks,
    Contacts,
    Classroom,
    Chat,
}

impl WorkspaceService {
    pub const ALL: [Self; 10] = [
        Self::Drive,
        Self::Docs,
        Self::Sheets,
        Self::Slides,
        Self::Calendar,
        Self::Gmail,
        Self::Tasks,
        Self::Contacts,
        Self::Classroom,
        Self::Chat,
    ];

    #[must_use]
    pub const fn api_base_url(self) -> &'static str {
        match self {
            Self::Drive => "https://www.googleapis.com/drive/v3",
            Self::Docs => "https://docs.googleapis.com/v1",
            Self::Sheets => "https://sheets.googleapis.com/v4",
            Self::Slides => "https://slides.googleapis.com/v1",
            Self::Calendar => "https://www.googleapis.com/calendar/v3",
            Self::Gmail => "https://gmail.googleapis.com/gmail/v1",
            Self::Tasks => "https://tasks.googleapis.com/tasks/v1",
            Self::Contacts => "https://people.googleapis.com/v1",
            Self::Classroom => "https://classroom.googleapis.com/v1",
            Self::Chat => "https://chat.googleapis.com/v1",
        }
    }

    #[must_use]
    pub const fn required_scope(self) -> &'static str {
        match self {
            Self::Drive => "https://www.googleapis.com/auth/drive.file",
            Self::Docs => "https://www.googleapis.com/auth/documents",
            Self::Sheets => "https://www.googleapis.com/auth/spreadsheets",
            Self::Slides => "https://www.googleapis.com/auth/presentations",
            Self::Calendar => "https://www.googleapis.com/auth/calendar.events",
            Self::Gmail => "https://www.googleapis.com/auth/gmail.modify",
            Self::Tasks => "https://www.googleapis.com/auth/tasks",
            Self::Contacts => "https://www.googleapis.com/auth/contacts.readonly",
            Self::Classroom => "https://www.googleapis.com/auth/classroom.courses.readonly",
            Self::Chat => "https://www.googleapis.com/auth/chat.messages.readonly",
        }
    }
}

/// HTTP method for REST request descriptors.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HttpMethod {
    Get,
    Post,
    Put,
    Patch,
    Delete,
}

/// Transport-agnostic HTTP request ready for `reqwest` / `gloo-net` / `fetch`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceHttpRequest {
    pub method: HttpMethod,
    pub url: String,
    pub headers: BTreeMap<String, String>,
    pub body_json: Option<String>,
}

/// OAuth2 client-side Bearer token session with expiration tracking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceAuthSession {
    pub access_token: String,
    pub granted_scopes: Vec<String>,
    pub expires_at_ms: u64,
}

impl WorkspaceAuthSession {
    #[must_use]
    pub fn is_valid(&self, now_ms: u64) -> bool {
        !self.access_token.is_empty() && now_ms + 30_000 < self.expires_at_ms
    }

    #[must_use]
    pub fn has_scope(&self, service: WorkspaceService) -> bool {
        let req = service.required_scope();
        self.granted_scopes.iter().any(|s| s == req)
    }
}

/// Pagination state for listing Google Workspace resources.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PageCursor {
    pub page_size: u32,
    pub page_token: Option<String>,
}

/// RFC 3986 percent-encoder for query parameters (supports full UTF-8 / Cyrillic).
#[must_use]
pub fn encode_uri_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        let unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');
        if unreserved {
            out.push(b as char);
        } else {
            const HEX: &[u8; 16] = b"0123456789ABCDEF";
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0F) as usize] as char);
        }
    }
    out
}

/// Pure Rust Google Workspace REST request builder for all 10 services.
#[derive(Debug, Clone)]
pub struct GoogleWorkspaceClient {
    pub session: WorkspaceAuthSession,
}

impl GoogleWorkspaceClient {
    #[must_use]
    pub fn new(session: WorkspaceAuthSession) -> Self {
        Self { session }
    }

    fn build_req(
        &self,
        service: WorkspaceService,
        method: HttpMethod,
        path: &str,
        query: &[(&str, String)],
        body_json: Option<String>,
    ) -> WorkspaceHttpRequest {
        let mut url = format!("{}{}", service.api_base_url(), path);
        if !query.is_empty() {
            url.push('?');
            for (idx, (k, v)) in query.iter().enumerate() {
                if idx > 0 {
                    url.push('&');
                }
                url.push_str(&encode_uri_component(k));
                url.push('=');
                url.push_str(&encode_uri_component(v));
            }
        }
        let mut headers = BTreeMap::new();
        headers.insert(
            "Authorization".into(),
            format!("Bearer {}", self.session.access_token),
        );
        headers.insert("Accept".into(), "application/json".into());
        if body_json.is_some() {
            headers.insert("Content-Type".into(), "application/json; charset=utf-8".into());
        }
        WorkspaceHttpRequest {
            method,
            url,
            headers,
            body_json,
        }
    }

    /// 1. Drive — list files with pagination & optional search query.
    #[must_use]
    pub fn list_drive_files(&self, query_filter: Option<&str>, page: &PageCursor) -> WorkspaceHttpRequest {
        let mut q = vec![
            ("pageSize", page.page_size.clamp(1, 100).to_string()),
            ("fields", "nextPageToken,files(id,name,mimeType,modifiedTime,size)".into()),
        ];
        if let Some(f) = query_filter.filter(|s| !s.trim().is_empty()) {
            q.push(("q", f.to_string()));
        }
        if let Some(tok) = &page.page_token {
            q.push(("pageToken", tok.clone()));
        }
        self.build_req(WorkspaceService::Drive, HttpMethod::Get, "/files", &q, None)
    }

    /// 2. Docs — create a new Google Doc.
    #[must_use]
    pub fn create_doc(&self, title: &str) -> WorkspaceHttpRequest {
        let escaped = title.replace('\\', "\\\\").replace('"', "\\\"");
        self.build_req(
            WorkspaceService::Docs,
            HttpMethod::Post,
            "/documents",
            &[],
            Some(format!("{{\"title\":\"{escaped}\"}}")),
        )
    }

    /// 3. Sheets — read A1 range values.
    #[must_use]
    pub fn read_sheet_range(&self, spreadsheet_id: &str, range_a1: &str) -> WorkspaceHttpRequest {
        let path = format!(
            "/spreadsheets/{}/values/{}",
            encode_uri_component(spreadsheet_id),
            encode_uri_component(range_a1)
        );
        self.build_req(WorkspaceService::Sheets, HttpMethod::Get, &path, &[], None)
    }

    /// 4. Slides — create presentation deck.
    #[must_use]
    pub fn create_presentation(&self, title: &str) -> WorkspaceHttpRequest {
        let escaped = title.replace('\\', "\\\\").replace('"', "\\\"");
        self.build_req(
            WorkspaceService::Slides,
            HttpMethod::Post,
            "/presentations",
            &[],
            Some(format!("{{\"title\":\"{escaped}\"}}")),
        )
    }

    /// 5. Calendar — list upcoming primary calendar events.
    #[must_use]
    pub fn list_calendar_events(&self, time_min_iso: &str, max_results: u32) -> WorkspaceHttpRequest {
        self.build_req(
            WorkspaceService::Calendar,
            HttpMethod::Get,
            "/calendars/primary/events",
            &[
                ("timeMin", time_min_iso.into()),
                ("singleEvents", "true".into()),
                ("orderBy", "startTime".into()),
                ("maxResults", max_results.clamp(1, 50).to_string()),
            ],
            None,
        )
    }

    /// 6. Gmail — list inbox messages with search query.
    #[must_use]
    pub fn list_gmail_messages(&self, search: &str, page: &PageCursor) -> WorkspaceHttpRequest {
        let mut q = vec![("maxResults", page.page_size.clamp(1, 50).to_string())];
        if !search.trim().is_empty() {
            q.push(("q", search.trim().into()));
        }
        if let Some(tok) = &page.page_token {
            q.push(("pageToken", tok.clone()));
        }
        self.build_req(WorkspaceService::Gmail, HttpMethod::Get, "/users/me/messages", &q, None)
    }

    /// 7. Tasks — list default tasklist items.
    #[must_use]
    pub fn list_tasks(&self) -> WorkspaceHttpRequest {
        self.build_req(
            WorkspaceService::Tasks,
            HttpMethod::Get,
            "/lists/@default/tasks",
            &[("showCompleted", "false".into())],
            None,
        )
    }

    /// 8. Contacts (People API) — list connections.
    #[must_use]
    pub fn list_contacts(&self, page_size: u32) -> WorkspaceHttpRequest {
        self.build_req(
            WorkspaceService::Contacts,
            HttpMethod::Get,
            "/people/me/connections",
            &[
                ("personFields", "names,emailAddresses".into()),
                ("pageSize", page_size.clamp(1, 100).to_string()),
            ],
            None,
        )
    }

    /// 9. Classroom — list active courses.
    #[must_use]
    pub fn list_classroom_courses(&self) -> WorkspaceHttpRequest {
        self.build_req(
            WorkspaceService::Classroom,
            HttpMethod::Get,
            "/courses",
            &[("courseStates", "ACTIVE".into())],
            None,
        )
    }

    /// 10. Chat — list spaces.
    #[must_use]
    pub fn list_chat_spaces(&self) -> WorkspaceHttpRequest {
        self.build_req(WorkspaceService::Chat, HttpMethod::Get, "/spaces", &[], None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_authenticated_requests_for_all_10_workspace_services() {
        let session = WorkspaceAuthSession {
            access_token: "ya29.test-token".into(),
            granted_scopes: WorkspaceService::ALL
                .iter()
                .map(|s| s.required_scope().to_string())
                .collect(),
            expires_at_ms: 1_000_000,
        };
        assert!(session.is_valid(500_000));
        assert!(WorkspaceService::ALL.iter().all(|&s| session.has_scope(s)));

        let client = GoogleWorkspaceClient::new(session);
        let drive = client.list_drive_files(Some("trashed = false"), &PageCursor { page_size: 25, page_token: None });
        assert!(drive.url.starts_with("https://www.googleapis.com/drive/v3/files?"));
        assert_eq!(drive.headers.get("Authorization").unwrap(), "Bearer ya29.test-token");

        let doc = client.create_doc("План замка");
        assert_eq!(doc.method, HttpMethod::Post);
        assert!(doc.body_json.unwrap().contains("План замка"));

        let sheet = client.read_sheet_range("sheet-1", "Точки!A1:D20");
        assert!(sheet.url.contains("%D0%A2%D0%BE%D1%87%D0%BA%D0%B8"));
        assert!(client.list_tasks().url.contains("/lists/@default/tasks"));
        assert!(client.list_classroom_courses().url.contains("classroom.googleapis.com"));
        assert!(client.list_chat_spaces().url.contains("chat.googleapis.com"));
    }
}
