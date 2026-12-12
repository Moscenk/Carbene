use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tokio::sync::oneshot;

/// 统一四级计算调度器（核心职责：递增 revision_id + 过期任务立即中止，防止 L3 xTB 算力堆积）
pub struct ComputeDispatcher {
    latest_revision: AtomicU64,
    active_cancel: Mutex<Option<oneshot::Sender<()>>>,
}

impl Default for ComputeDispatcher {
    fn default() -> Self {
        Self {
            latest_revision: AtomicU64::new(0),
            active_cancel: Mutex::new(None),
        }
    }
}

impl ComputeDispatcher {
    /// 分配新的 revision_id，并立刻取消上一个仍在后台运行的 L3 任务
    pub fn begin_l3_job(&self) -> (u64, oneshot::Receiver<()>) {
        let rev = self.latest_revision.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = oneshot::channel();
        if let Ok(mut guard) = self.active_cancel.lock() {
            if let Some(prev_tx) = guard.take() {
                let _ = prev_tx.send(());
            }
            *guard = Some(tx);
        }
        (rev, rx)
    }

    pub fn is_latest(&self, rev: u64) -> bool {
        self.latest_revision.load(Ordering::SeqCst) == rev
    }

    pub fn cancel_active(&self) {
        self.latest_revision.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut guard) = self.active_cancel.lock() {
            if let Some(prev_tx) = guard.take() {
                let _ = prev_tx.send(());
            }
        }
    }
}
