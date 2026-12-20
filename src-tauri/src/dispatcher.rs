use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tokio::sync::oneshot;

/// 统一四级计算调度器（支持单任务抢占与按分子 ID 隔离的并发队列取消）
pub struct ComputeDispatcher {
    latest_revision: AtomicU64,
    active_cancel: Mutex<Option<oneshot::Sender<()>>>,
    scoped_cancels: Mutex<HashMap<String, (u64, oneshot::Sender<()>)>>,
}

impl Default for ComputeDispatcher {
    fn default() -> Self {
        Self {
            latest_revision: AtomicU64::new(0),
            active_cancel: Mutex::new(None),
            scoped_cancels: Mutex::new(HashMap::new()),
        }
    }
}

impl ComputeDispatcher {
    /// 分配新的 revision_id，并立刻取消上一个仍在后台运行的 L3 单任务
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

    /// 按分子/反应 key 分配并发任务：仅取消同一 key 的旧任务，不干扰其他分子并发执行
    pub fn begin_scoped_job(&self, key: &str) -> (u64, oneshot::Receiver<()>) {
        let rev = self.latest_revision.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = oneshot::channel();
        if let Ok(mut guard) = self.scoped_cancels.lock() {
            if let Some((_, prev_tx)) = guard.insert(key.to_string(), (rev, tx)) {
                let _ = prev_tx.send(());
            }
        }
        (rev, rx)
    }

    pub fn is_scoped_latest(&self, key: &str, rev: u64) -> bool {
        self.scoped_cancels
            .lock()
            .ok()
            .and_then(|g| g.get(key).map(|(r, _)| *r == rev))
            .unwrap_or(false)
    }

    pub fn finish_scoped_job(&self, key: &str, rev: u64) {
        if let Ok(mut guard) = self.scoped_cancels.lock() {
            if guard.get(key).map(|(r, _)| *r == rev).unwrap_or(false) {
                guard.remove(key);
            }
        }
    }

    pub fn cancel_scoped_job(&self, key: &str) {
        if let Ok(mut guard) = self.scoped_cancels.lock() {
            if let Some((_, tx)) = guard.remove(key) {
                let _ = tx.send(());
            }
        }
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
        if let Ok(mut guard) = self.scoped_cancels.lock() {
            for (_, (_, tx)) in guard.drain() {
                let _ = tx.send(());
            }
        }
    }
}
