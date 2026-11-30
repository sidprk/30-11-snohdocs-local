// useMarqueeSelection.js
import { useState, useRef, useEffect, useCallback } from "react";

/**
 * Standard OS-like Marquee (Rubber-Band) Selection Hook
 * 
 * Features:
 * - Click and drag across canvas / table / grid to select multiple items (files/folders).
 * - Real-time AABB intersection detection against [data-selectable-item="true"].
 * - Modifier key support: Shift / Ctrl / Meta to add to / retain existing selection.
 * - Single click on empty space deselects all items.
 * - Smooth auto-scrolling when dragging near top/bottom edges (enables selecting 20+ files spanning beyond fold).
 * - Suppresses subsequent click events after drag finishes to avoid accidental preview / navigation.
 * - Preserves native drag-and-drop for items that are already selected.
 */
export const useMarqueeSelection = ({
  containerRef,
  currentViewFiles = [],
  currentViewFolders = [],
  selectedItems = [],
  setSelectedItems,
  enabled = true,
}) => {
  const [isMarqueeSelecting, setIsMarqueeSelecting] = useState(false);
  const [marqueeBox, setMarqueeBox] = useState(null);
  const [dragMode, setDragMode] = useState("normal"); // "normal" | "add" | "subtract" | "toggle"

  const isMouseDownRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const isMarqueeActiveRef = useRef(false);
  const initialSelectedItemsRef = useRef([]);
  const scrollIntervalRef = useRef(null);
  const animationFrameRef = useRef(null);

  const selectedItemsRef = useRef(selectedItems);
  const currentViewFilesRef = useRef(currentViewFiles);
  const currentViewFoldersRef = useRef(currentViewFolders);

  useEffect(() => {
    selectedItemsRef.current = selectedItems;
  }, [selectedItems]);

  useEffect(() => {
    currentViewFilesRef.current = currentViewFiles;
  }, [currentViewFiles]);

  useEffect(() => {
    currentViewFoldersRef.current = currentViewFolders;
  }, [currentViewFolders]);

  const updateSelectionFromBox = useCallback((boxLeft, boxTop, boxRight, boxBottom, keyState = {}) => {
    const container = containerRef.current;
    if (!container) return;

    const selectableElements = container.querySelectorAll('[data-selectable-item="true"]');
    const files = currentViewFilesRef.current || [];
    const folders = currentViewFoldersRef.current || [];

    const intersectingItems = [];

    selectableElements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const intersects = !(
        rect.right < boxLeft ||
        rect.left > boxRight ||
        rect.bottom < boxTop ||
        rect.top > boxBottom
      );

      if (intersects) {
        const idStr = el.getAttribute("data-item-id");
        const type = el.getAttribute("data-item-type");
        const idNum = Number(idStr);

        if (type === "folder") {
          const folder = folders.find((f) => Number(f.id) === idNum);
          intersectingItems.push({
            id: idNum,
            type: "folder",
            name: folder?.name || folder?.filename || "",
          });
        } else {
          const file = files.find(
            (f) => Number(f.document_id || f.id) === idNum || Number(f.id) === idNum
          );
          const normId = file ? Number(file.document_id || file.id) : idNum;
          intersectingItems.push({
            id: normId,
            type: "file",
            isVersion: false,
            document_id: normId,
            filename: file?.filename || file?.name || "",
          });
        }
      }
    });

    const isAlt = !!keyState.altKey;
    const isCtrlOrMeta = !!(keyState.ctrlKey || keyState.metaKey);
    const isShift = !!keyState.shiftKey;

    if (isAlt) {
      setDragMode("subtract");
      // SUBTRACT MODE: Remove intersecting items from existing selection
      const intersectingKeys = new Set(intersectingItems.map((i) => `${i.type}-${i.id}`));
      const initial = initialSelectedItemsRef.current || [];
      const remaining = initial.filter((item) => !intersectingKeys.has(`${item.type}-${item.id}`));
      setSelectedItems(remaining);
    } else if (isCtrlOrMeta) {
      setDragMode("toggle");
      // TOGGLE MODE: Invert selection of intersecting items
      const initial = initialSelectedItemsRef.current || [];
      const initialMap = new Map();
      initial.forEach((item) => initialMap.set(`${item.type}-${item.id}`, item));

      intersectingItems.forEach((item) => {
        const key = `${item.type}-${item.id}`;
        if (initialMap.has(key)) {
          initialMap.delete(key);
        } else {
          initialMap.set(key, item);
        }
      });
      setSelectedItems(Array.from(initialMap.values()));
    } else if (isShift) {
      setDragMode("add");
      // ADD MODE: Union with initial items
      const initial = initialSelectedItemsRef.current || [];
      const itemMap = new Map();
      initial.forEach((item) => itemMap.set(`${item.type}-${item.id}`, item));
      intersectingItems.forEach((item) => itemMap.set(`${item.type}-${item.id}`, item));
      setSelectedItems(Array.from(itemMap.values()));
    } else {
      setDragMode("normal");
      // NORMAL DRAG: Replace with currently intersecting items
      const itemMap = new Map();
      intersectingItems.forEach((item) => itemMap.set(`${item.type}-${item.id}`, item));
      setSelectedItems(Array.from(itemMap.values()));
    }
  }, [containerRef, setSelectedItems]);

  const latestPosRef = useRef({ x: 0, y: 0, isModifierKey: false });

  const handleAutoScroll = useCallback((currentY) => {
    const container = containerRef.current;
    if (!container) return;

    const scrollEl = container.querySelector(".overflow-y-auto") || container;
    const rect = scrollEl.getBoundingClientRect();
    const threshold = 40;
    const maxSpeed = 20;

    let speed = 0;
    if (currentY > rect.bottom - threshold && currentY < rect.bottom + 80) {
      const factor = Math.min(1, (currentY - (rect.bottom - threshold)) / threshold);
      speed = Math.max(4, factor * maxSpeed);
    } else if (currentY < rect.top + threshold && currentY > rect.top - 80) {
      const factor = Math.min(1, ((rect.top + threshold) - currentY) / threshold);
      speed = -Math.max(4, factor * maxSpeed);
    }

    if (speed !== 0) {
      if (!scrollIntervalRef.current) {
        scrollIntervalRef.current = setInterval(() => {
          scrollEl.scrollTop += speed;
          if (isMarqueeActiveRef.current && startPosRef.current && latestPosRef.current) {
            const startX = startPosRef.current.x;
            const startY = startPosRef.current.y;
            const curX = latestPosRef.current.x;
            const curY = latestPosRef.current.y;
            const boxLeft = Math.min(startX, curX);
            const boxTop = Math.min(startY, curY);
            const boxRight = Math.max(startX, curX);
            const boxBottom = Math.max(startY, curY);
            updateSelectionFromBox(boxLeft, boxTop, boxRight, boxBottom, latestPosRef.current.isModifierKey);
          }
        }, 20);
      }
    } else {
      if (scrollIntervalRef.current) {
        clearInterval(scrollIntervalRef.current);
        scrollIntervalRef.current = null;
      }
    }
  }, [containerRef, updateSelectionFromBox]);

  const handleMouseMove = useCallback((e) => {
    if (!isMouseDownRef.current) return;

    const currentX = e.clientX;
    const currentY = e.clientY;
    const startX = startPosRef.current.x;
    const startY = startPosRef.current.y;
    const keyState = {
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      shiftKey: e.shiftKey,
    };

    latestPosRef.current = { x: currentX, y: currentY, ...keyState };

    const dx = currentX - startX;
    const dy = currentY - startY;

    if (!isMarqueeActiveRef.current) {
      if (Math.hypot(dx, dy) < 5) {
        return;
      }
      isMarqueeActiveRef.current = true;
      setIsMarqueeSelecting(true);
      document.body.style.userSelect = "none";
      document.body.style.webkitUserSelect = "none";
    }

    if (e.cancelable) {
      e.preventDefault();
    }

    const boxLeft = Math.min(startX, currentX);
    const boxTop = Math.min(startY, currentY);
    const boxWidth = Math.abs(currentX - startX);
    const boxHeight = Math.abs(currentY - startY);
    const boxRight = boxLeft + boxWidth;
    const boxBottom = boxTop + boxHeight;

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
    }

    animationFrameRef.current = requestAnimationFrame(() => {
      setMarqueeBox({
        left: boxLeft,
        top: boxTop,
        width: boxWidth,
        height: boxHeight,
      });

      handleAutoScroll(currentY);

      updateSelectionFromBox(boxLeft, boxTop, boxRight, boxBottom, keyState);
    });
  }, [handleAutoScroll, updateSelectionFromBox]);

  const handleMouseUp = useCallback((e) => {
    window.removeEventListener("mousemove", handleMouseMove);
    window.removeEventListener("mouseup", handleMouseUp);

    document.body.style.userSelect = "";
    document.body.style.webkitUserSelect = "";

    if (scrollIntervalRef.current) {
      clearInterval(scrollIntervalRef.current);
      scrollIntervalRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    const wasMarqueeActive = isMarqueeActiveRef.current;
    isMouseDownRef.current = false;
    isMarqueeActiveRef.current = false;
    setIsMarqueeSelecting(false);
    setMarqueeBox(null);
    setDragMode("normal");

    if (wasMarqueeActive) {
      // Swallows the trailing click event so releasing the drag over a row does not trigger preview/nav
      const preventTrailingClick = (clickEvent) => {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
        clickEvent.stopImmediatePropagation();
        window.removeEventListener("click", preventTrailingClick, true);
      };
      window.addEventListener("click", preventTrailingClick, true);
      setTimeout(() => {
        window.removeEventListener("click", preventTrailingClick, true);
      }, 80);
    } else {
      // Pure click without dragging
      const isModifierKey = e.shiftKey || e.ctrlKey || e.metaKey;
      const clickedItem = e.target.closest('[data-selectable-item="true"]');
      // If user clicked empty whitespace on canvas, deselect all (unless Shift/Ctrl held)
      if (!clickedItem && !isModifierKey) {
        setSelectedItems([]);
      }
    }
  }, [handleMouseMove, setSelectedItems]);

  const handleMouseDown = useCallback((e) => {
    if (!enabled) return;
    if (e.button !== 0) return; // Only left-click

    // Allow normal checkbox toggle
    if (e.target.closest('input[type="checkbox"]')) {
      return;
    }

    // Ignore form inputs / editable text
    if (e.target.closest('input, textarea, select')) {
      return;
    }

    // Ignore table headers (sort triggers)
    if (e.target.closest("thead, th")) {
      return;
    }

    // Ignore modals, dropdown menus, context menus
    if (e.target.closest('[role="menu"], [role="menuitem"], .modal, .context-menu')) {
      return;
    }

    // Ignore action buttons (3-dots menu, action column buttons)
    if (e.target.closest('td:last-child button, [data-action-button="true"], .action-buttons button')) {
      return;
    }

    // Ignore native scrollbar clicks
    const container = containerRef.current;
    if (container) {
      const scrollEl = container.querySelector(".overflow-y-auto") || container;
      const scrollRect = scrollEl.getBoundingClientRect();
      if (e.clientX > scrollRect.left + scrollEl.clientWidth) {
        return;
      }
    }

    const isModifierKey = e.shiftKey || e.ctrlKey || e.metaKey || e.altKey;

    isMouseDownRef.current = true;
    startPosRef.current = { x: e.clientX, y: e.clientY };
    isMarqueeActiveRef.current = false;
    initialSelectedItemsRef.current = [...selectedItemsRef.current];

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  }, [enabled, containerRef, handleMouseMove, handleMouseUp]);

  useEffect(() => {
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      if (scrollIntervalRef.current) {
        clearInterval(scrollIntervalRef.current);
      }
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      document.body.style.userSelect = "";
      document.body.style.webkitUserSelect = "";
    };
  }, [handleMouseMove, handleMouseUp]);

  return {
    isMarqueeSelecting,
    marqueeBox,
    dragMode,
    handleMouseDown,
  };
};

export default useMarqueeSelection;
