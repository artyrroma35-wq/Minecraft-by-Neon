//! Pure Rust ViewModel port of `src/components/GmailModal.tsx` — inbox/compose
//! state machine, reply header parser, templates, and explicit confirmation gate.

use mc_services::gmail::{
    build_coop_invite_email_template, build_world_report_email_template, is_valid_email_address,
    GmailMessageDetail, GmailMessageSummary, GmailWorldContext,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GmailTab {
    Inbox,
    Compose,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InboxFilter {
    Inbox,
    Sent,
    Unread,
    All,
}

impl InboxFilter {
    #[must_use]
    pub const fn as_label_id(self) -> &'static str {
        match self {
            Self::Inbox => "INBOX",
            Self::Sent => "SENT",
            Self::Unread => "UNREAD",
            Self::All => "ALL",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PendingGmailAction {
    Send {
        to: String,
        subject: String,
        body: String,
    },
    Draft {
        to: String,
        subject: String,
        body: String,
    },
    Trash {
        message: GmailMessageSummary,
    },
}

/// Extracts a valid email address from an RFC 5322 `From:` header (`Name <addr@example.com>`).
#[must_use]
pub fn extract_sender_email(from_header: &str) -> String {
    if let Some(start) = from_header.find('<')
        && let Some(end) = from_header[start + 1..].find('>')
    {
        let candidate = from_header[start + 1..start + 1 + end].trim();
        if is_valid_email_address(candidate) {
            return candidate.to_string();
        }
    }
    let trimmed = from_header.trim();
    if is_valid_email_address(trimmed) {
        trimmed.to_string()
    } else {
        String::new()
    }
}

#[derive(Debug, Clone)]
pub struct GmailModalState {
    pub active_tab: GmailTab,
    pub filter: InboxFilter,
    pub search_text: String,
    pub messages: Vec<GmailMessageSummary>,
    pub selected_message: Option<GmailMessageDetail>,
    pub compose_to: String,
    pub compose_subject: String,
    pub compose_body: String,
    pub status_message: Option<String>,
    pub error_message: Option<String>,
    pub pending_confirm: Option<PendingGmailAction>,
}

impl GmailModalState {
    #[must_use]
    pub fn new(world_context: &GmailWorldContext, initial_recipient: Option<&str>) -> Self {
        let initial_to = initial_recipient.map(str::trim).unwrap_or("");
        let tpl = build_coop_invite_email_template(world_context);
        Self {
            active_tab: if !initial_to.is_empty() {
                GmailTab::Compose
            } else {
                GmailTab::Inbox
            },
            filter: InboxFilter::Inbox,
            search_text: String::new(),
            messages: Vec::new(),
            selected_message: None,
            compose_to: initial_to.to_string(),
            compose_subject: tpl.subject,
            compose_body: tpl.body,
            status_message: None,
            error_message: None,
            pending_confirm: None,
        }
    }

    pub fn apply_coop_template(&mut self, ctx: &GmailWorldContext) {
        let tpl = build_coop_invite_email_template(ctx);
        self.compose_subject = tpl.subject;
        self.compose_body = tpl.body;
        self.status_message = Some("Подставлен шаблон приглашения в кооперативный мир.".to_string());
    }

    pub fn apply_report_template(&mut self, ctx: &GmailWorldContext) {
        let tpl = build_world_report_email_template(ctx);
        self.compose_subject = tpl.subject;
        self.compose_body = tpl.body;
        self.status_message =
            Some("Подставлен отчёт о текущем мире и метках координат.".to_string());
    }

    pub fn start_reply(&mut self, msg: &GmailMessageDetail) {
        self.compose_to = extract_sender_email(&msg.summary.from);
        self.compose_subject = if msg.summary.subject.starts_with("Re:") {
            msg.summary.subject.clone()
        } else {
            format!("Re: {}", msg.summary.subject)
        };
        let quoted: String = msg.body_text.chars().take(600).collect();
        self.compose_body = format!(
            "\n\n--- Исходное письмо от {} ---\n{quoted}",
            msg.summary.from
        );
        self.active_tab = GmailTab::Compose;
    }

    /// Validates compose fields and arms the mandatory explicit confirmation gate before sending.
    pub fn request_send_email(&mut self) -> bool {
        self.error_message = None;
        if !is_valid_email_address(&self.compose_to) {
            self.error_message =
                Some("Введите корректный email получателя (например, friend@gmail.com).".to_string());
            return false;
        }
        if self.compose_subject.trim().is_empty() || self.compose_body.trim().is_empty() {
            self.error_message = Some("Заполните тему и текст письма перед отправкой.".to_string());
            return false;
        }
        self.pending_confirm = Some(PendingGmailAction::Send {
            to: self.compose_to.trim().to_string(),
            subject: self.compose_subject.trim().to_string(),
            body: self.compose_body.clone(),
        });
        true
    }

    /// Validates recipient and arms the mandatory explicit confirmation gate before saving draft.
    pub fn request_save_draft(&mut self) -> bool {
        self.error_message = None;
        if !is_valid_email_address(&self.compose_to) {
            self.error_message =
                Some("Укажите корректный email получателя для сохранения черновика.".to_string());
            return false;
        }
        let subject = if self.compose_subject.trim().is_empty() {
            "Черновик из Minecraft".to_string()
        } else {
            self.compose_subject.trim().to_string()
        };
        self.pending_confirm = Some(PendingGmailAction::Draft {
            to: self.compose_to.trim().to_string(),
            subject,
            body: self.compose_body.clone(),
        });
        true
    }

    pub fn take_confirmed_action(&mut self) -> Option<PendingGmailAction> {
        self.pending_confirm.take()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_services::cloud_saves_validation::{GameMode, WorldDimension};

    #[test]
    fn extracts_sender_and_gates_send_behind_confirmation() {
        assert_eq!(extract_sender_email("Steve <steve@example.com>"), "steve@example.com");
        let ctx = GmailWorldContext {
            seed: "42".into(),
            mode: GameMode::Survival,
            dimension: WorldDimension::Overworld,
            day_count: 2,
            biome: "plains".into(),
            x: 0.0,
            y: 64.0,
            z: 0.0,
            blocks_mined: 10,
            blocks_placed: 5,
            mobs_defeated: 1,
            xp_level: 3,
            advancements_unlocked: 1,
            advancements_total: 10,
            room_id: "ROOM-1".into(),
            connected_multiplayer: true,
            invite_url: "https://example.com/?room=ROOM-1".into(),
            waypoints: Vec::new(),
        };
        let mut state = GmailModalState::new(&ctx, Some("alex@example.com"));
        assert_eq!(state.active_tab, GmailTab::Compose);
        assert!(state.request_send_email());
        assert!(matches!(state.take_confirmed_action(), Some(PendingGmailAction::Send { .. })));
    }
}
