export const DEFAULT_MEMBER_QUEUE_LIMIT = 1;
export const MAX_MEMBER_QUEUE_LIMIT = 20;

export const getRoomQueueItems = (room) => {
  const legacyItems = Object.entries(room?.queue || {})
    .filter(([, item]) => item?.videoId)
    .map(([queueId, item]) => ({
      ...item,
      id: `legacy:${queueId}`,
      queueId,
      queueOwnerUid: "__legacy__",
      queueSource: "queue",
      dbPath: `queue/${queueId}`
    }));

  const memberItems = Object.entries(room?.memberQueue || {}).flatMap(([ownerUid, memberQueue]) =>
    Object.entries(memberQueue || {})
      .filter(([, item]) => item?.videoId)
      .map(([queueId, item]) => ({
        ...item,
        id: `member:${ownerUid}:${queueId}`,
        queueId,
        queueOwnerUid: ownerUid,
        queueSource: "memberQueue",
        dbPath: `memberQueue/${ownerUid}/${queueId}`
      }))
  );

  return [...legacyItems, ...memberItems].sort((a, b) => (a.order || 0) - (b.order || 0));
};
