/** 목록과 읽기 도구줄에서 동일한 테마를 전환한다. */
import { Sun, Moon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useColorTheme } from '@/hooks/use-color-theme';

/** 현재 테마에서 이동할 수 있는 쪽을 아이콘과 접근성 이름으로 알려준다. */
export function ColorThemeToggle() {
  const { colorTheme, toggleColorTheme } = useColorTheme();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 rounded-md text-sidebar-foreground max-md:size-11"
      onClick={toggleColorTheme}
      aria-label={colorTheme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}
    >
      {colorTheme === 'dark' ? <Sun strokeWidth={1.5} /> : <Moon strokeWidth={1.5} />}
    </Button>
  );
}
