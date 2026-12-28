import React, { useEffect, useId, useRef, useState } from "react";
import { 
  DndContext, 
  closestCenter, 
  KeyboardSensor, 
  PointerSensor, 
  useSensor, 
  useSensors 
} from "@dnd-kit/core";
import { 
  arrayMove, 
  SortableContext, 
  sortableKeyboardCoordinates, 
  verticalListSortingStrategy, 
  useSortable 
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { 
  GripVertical, 
  Trash2, 
  Play, 
  Music, 
  User, 
  ListMusic,
  Settings2,
  ChevronUp,
  ChevronDown
} from "lucide-react";

// Individual Sortable Item Component
const SortableQueueItem = ({
  item,
  index,
  totalItems,
  pendingCount,
  queueLimit,
  isHost,
  onMove,
  onPlayNow,
  onRemove
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: item.id, disabled: !isHost });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 50 : 1,
    animationDelay: `${Math.min(index, 8) * 45}ms`
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`queue-song-enter flex items-center gap-2 md:gap-2 p-1.5 md:p-2.5 rounded-xl border transition ${
        isDragging
          ? "bg-slate-800 border-emerald-400 shadow-xl"
          : "bg-slate-950/70 border-slate-800/80 hover:border-slate-700"
      }`}
    >
      {/* Drag handle for Host */}
      {isHost && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Kéo thả để sắp xếp: ${item.title}`}
          className="flex h-11 w-8 flex-shrink-0 cursor-grab items-center justify-center rounded-lg text-slate-500 transition hover:bg-white/5 hover:text-emerald-300 active:cursor-grabbing touch-none"
          title="Kéo thả để sắp xếp"
        >
          <GripVertical className="w-4 h-4" />
        </button>
      )}

      {/* Item Order Index */}
      <span className="font-mono text-xs md:text-xs font-bold text-emerald-300 w-5 text-center flex-shrink-0">
        #{index + 1}
      </span>

      {/* Thumbnail */}
      <img
        src={item.thumbnail}
        alt={item.title}
        loading="lazy"
        decoding="async"
        className="w-16 h-11 md:w-14 md:h-9 object-cover rounded-lg flex-shrink-0 bg-slate-900"
      />

      {/* Song Info */}
      <div className="min-w-0 flex-1">
        <h4 className="text-[13px] leading-5 md:text-xs md:leading-normal font-semibold text-white line-clamp-2 md:truncate break-words" title={item.title}>
          {item.title}
        </h4>
        <div className="flex items-center gap-1.5 text-xs md:text-[10px] text-slate-400 mt-1 md:mt-0.5">
          <User className="w-3.5 h-3.5 md:w-3 md:h-3 text-slate-500" />
          <span className="truncate">{item.addedBy || "Thành viên"}</span>
          {item.addedByUid && (
            <span className="flex-shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-medium text-slate-300" title="Số bài đang chờ của người này">
              {pendingCount}/{queueLimit}
            </span>
          )}
        </div>
      </div>

      {/* Host Actions */}
      {isHost && (
        <div className="flex items-center gap-1 flex-shrink-0">
          {totalItems > 1 && (
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => onMove?.(index, index - 1)}
                disabled={index === 0}
                aria-label={`Đưa bài lên trên: ${item.title}`}
                title="Đưa lên trên"
                className="flex h-6 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onMove?.(index, index + 1)}
                disabled={index === totalItems - 1}
                aria-label={`Đưa bài xuống dưới: ${item.title}`}
                title="Đưa xuống dưới"
                className="flex h-6 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => onPlayNow(item)}
            aria-label={`Phát ngay: ${item.title}`}
            title="Phát ngay bài này"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300 transition-colors hover:bg-emerald-500 hover:text-slate-950"
          >
            <Play className="w-4 h-4 md:w-3.5 md:h-3.5 fill-current" />
          </button>
          <button
            type="button"
            onClick={() => onRemove(item)}
            aria-label={`Xóa khỏi danh sách chờ: ${item.title}`}
            title="Xóa bài khỏi danh sách"
            className="flex h-10 w-10 min-h-11 min-w-11 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-rose-500/20 hover:text-rose-400"
          >
            <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

export const QueueList = React.memo(({
  queueItems = [],
  isHost,
  queueLimit = 1,
  onQueueLimitChange,
  onReorder,
  onPlayNow,
  onRemove
}) => {
  const [isLimitOpen, setIsLimitOpen] = useState(false);
  const limitSettingsId = useId();
  const limitSettingsRef = useRef(null);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5
      }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  );
  const pendingByMember = queueItems.reduce((counts, item) => {
    if (item.addedByUid) counts[item.addedByUid] = (counts[item.addedByUid] || 0) + 1;
    return counts;
  }, {});

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = queueItems.findIndex((item) => item.id === active.id);
    const newIndex = queueItems.findIndex((item) => item.id === over.id);

    if (oldIndex !== -1 && newIndex !== -1) {
      const newArray = arrayMove(queueItems, oldIndex, newIndex);
      onReorder(newArray);
    }
  };

  useEffect(() => {
    if (!isLimitOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!limitSettingsRef.current?.contains(event.target)) setIsLimitOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsLimitOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isLimitOpen]);

  return (
    <div className="ambient-card queue-list-enter relative z-10 flex h-full min-h-0 flex-col rounded-2xl p-2.5 shadow-xl md:rounded-3xl md:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListMusic className="h-5 w-5 flex-shrink-0 text-emerald-300" />
          <h3 className="truncate text-base font-bold text-white md:text-sm">Danh Sách Chờ</h3>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-sm font-bold text-emerald-200 md:text-xs">
            {queueItems.length}
          </span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          {isHost && (
            <div className="relative" ref={limitSettingsRef}>
              <button
                type="button"
                onClick={() => setIsLimitOpen((open) => !open)}
                aria-label="Cấu hình giới hạn bài trong hàng chờ"
                aria-expanded={isLimitOpen}
                aria-controls={limitSettingsId}
                title="Giới hạn bài đang chờ mỗi người"
                className="queue-limit-trigger flex min-h-11 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 text-[10px] font-semibold text-slate-300 transition-colors duration-200 hover:bg-white/10 hover:text-white"
              >
                <Settings2 className="h-4 w-4 text-emerald-300" />
                <span className="hidden sm:inline">{queueLimit} bài/người</span>
              </button>
              {isLimitOpen && (
                <div id={limitSettingsId} className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-white/10 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-xl">
                  <div className="mb-3">
                    <p className="text-xs font-semibold text-white">Giới hạn hàng chờ</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Số bài mỗi người có thể thêm.</p>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-white/5 p-1.5">
                    <button
                      type="button"
                      onClick={() => onQueueLimitChange?.(queueLimit - 1)}
                      disabled={queueLimit <= 1}
                      aria-label="Giảm giới hạn bài chờ mỗi người"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >−</button>
                    <span className="text-xs font-bold text-white">{queueLimit} bài/người</span>
                    <button
                      type="button"
                      onClick={() => onQueueLimitChange?.(queueLimit + 1)}
                      disabled={queueLimit >= 20}
                      aria-label="Tăng giới hạn bài chờ mỗi người"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >+</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {isHost && queueItems.length > 1 && <span className="hidden text-[10px] italic text-slate-400 xl:inline">Kéo giữ để đổi thứ tự</span>}
        </div>
      </div>

      {queueItems.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-10 text-center text-slate-400 text-xs">
          <Music className="w-10 h-10 mb-2 opacity-30 text-indigo-300" />
          <p className="font-medium text-slate-300">Danh sách chờ đang trống</p>
          <p className="text-xs text-slate-400 mt-0.5">
            Hãy tìm bài hát và bấm "Thêm vào danh sách"!
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-1 md:space-y-2 pr-0.5 md:pr-1 min-h-[220px]">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={queueItems.map((item) => item.id)}
              strategy={verticalListSortingStrategy}
            >
              {queueItems.map((item, index) => (
                <SortableQueueItem
                  key={item.id}
                  item={item}
                  index={index}
                  totalItems={queueItems.length}
                  pendingCount={pendingByMember[item.addedByUid] || 0}
                  queueLimit={queueLimit}
                  isHost={isHost}
                  onMove={(fromIndex, toIndex) => {
                    if (toIndex < 0 || toIndex >= queueItems.length) return;
                    onReorder(arrayMove(queueItems, fromIndex, toIndex));
                  }}
                  onPlayNow={onPlayNow}
                  onRemove={onRemove}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
});
